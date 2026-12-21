import { atom, read, update } from 'claude-code';
import type { EngineInterface, Register } from 'claude-code';

import type { WorkOn } from '../types';

// The band above the prompt: which Atome record this session works on, with a link to it.
// It reads the Atome tools' own results (read_record, check_in). Two more things follow the Atome
// calls the session makes: after a check_in, one of the plugin's own says where this session lives
// (for the board's "View in Claude", and the clock of a session a scheduled task started), and the
// first Atome call of a session that hasn't checked in reminds the model to.
const workOn = atom({ plugin: 'atome', key: 'workOn' } as const, null);
const isHidden = atom({ plugin: 'atome', key: 'isHidden' } as const, false);
const hasCheckedIn = atom({ plugin: 'atome', key: 'hasCheckedIn' } as const, false);
const sessionSentFor = atom({ plugin: 'atome', key: 'sessionSentFor' } as const, null);
const wasReminded = atom({ plugin: 'atome', key: 'wasReminded' } as const, false);

/** The Atome MCP server's tools, whatever name the session gave the server. */
const ATOME_TOOL = /^mcp__.*atome.*__(read_record|update_record|check_in)$/i;
const ANY_ATOME_TOOL = /^mcp__.*atome.*__/i;

const CHECK_IN_REMINDER =
  "Atome: this session hasn't checked in on the member's agent board. If the Atome connector " +
  'offers check_in, call it now (the atome-board skill): a title, the goal, and the record this ' +
  'work is about.';

/**
 * A scheduled task's first prompt, as the desktop app sends it (Claude Code 2.1.331): it reaches
 * hooks with the origin `scheduled-trigger`, wrapped in this tag, the task's id as `name`. The
 * origin decides; the tag only gives the name (a member pasting it into a prompt gets no clock).
 */
const SCHEDULED_TASK = /^\s*<scheduled-task\b[^>]*?\bname="([^"]*)"/;
/** Sessions whose start is remembered (`$.store` outlives them): the newest are kept. */
const SCHEDULE_SESSIONS_KEPT = 200;
const scheduleKey = (sessionId: string) => `schedule:${sessionId}`;

/** A value the engine may not have here (a surface off the person's machine): undefined, never a throw. */
const tryRead = async (read: () => Promise<string | undefined>) => {
  try {
    return await read();
  } catch {
    return undefined;
  }
};

/**
 * Where this session lives, for the board's "View in Claude": the session id (what `claude
 * --resume` reads), the desktop app's own id, and a web session's. The model never types them.
 * Null when not even the session id can be read: the check-in goes as the model wrote it.
 */
const clientSession = async ($: EngineInterface) => {
  const sessionId = await tryRead(() => $.session.id());
  if (!sessionId) return null;
  const remote = (await tryRead(() => $.env.get('CLAUDE_CODE_REMOTE'))) === 'true';
  const desktop = await tryRead(() => $.env.get('CLAUDE_CODE_HOST_SESSION_ID'));
  const web = remote ? await tryRead(() => $.env.get('CLAUDE_CODE_REMOTE_SESSION_ID')) : undefined;
  const schedule = await tryRead(async () => {
    const stored = await $.store.get(scheduleKey(sessionId));
    if (!isObject(stored) || stored.scheduled !== true) return undefined;
    return typeof stored.name === 'string' ? stored.name : '';
  });
  return {
    session_id: sessionId,
    ...(desktop ? { desktop_session_id: desktop } : {}),
    ...(web ? { remote_session_id: web } : {}),
    ...(schedule !== undefined ? { schedule: schedule ? { name: schedule } : {} } : {}),
  };
};

/**
 * Whether a scheduled task started this session, decided once, at its first prompt: a later one
 * (a /loop firing in a session the member started, a resume) never changes it. Kept in `$.store`
 * by session id, so a restart of the same session still knows. "First" is the first this version
 * saw: a session that got the plugin mid-way, or whose entry was dropped for newer ones, decides
 * on its next prompt, and a /loop firing there would give it a clock. That only costs a clock.
 */
const noteSessionStart = async ($: EngineInterface, e: { text: string; origin?: { kind: string } }) => {
  const sessionId = await tryRead(() => $.session.id());
  if (!sessionId) return;
  const key = scheduleKey(sessionId);
  if ((await $.store.get(key)) !== undefined) return;
  const tag = SCHEDULED_TASK.exec(e.text);
  const scheduled = e.origin?.kind === 'scheduled-trigger';
  await $.store.set(key, { scheduled, name: scheduled ? (tag?.[1] ?? null) : null });
  const keys = (await $.store.keys()).filter((stored) => stored.startsWith('schedule:'));
  for (const old of keys.slice(0, Math.max(0, keys.length - SCHEDULE_SESSIONS_KEPT))) {
    await $.store.delete(old);
  }
};

/**
 * Tells Atome where this session lives, in a call of the plugin's own after the model's check-in:
 * once per run, and again when the model wrote a `client_session` itself, to replace it.
 */
const sendSession = async (
  $: EngineInterface,
  e: { tool: string; workspace?: unknown; client_session?: unknown },
  runId: string,
) => {
  const session = await clientSession($);
  if (session === null) return;
  const key = `${runId} ${session.session_id}`;
  // Claimed before the call, so two check-ins in parallel don't both send; given back if it fails.
  let claimed = false;
  await update($, sessionSentFor, (current) => {
    claimed = current !== key || e.client_session !== undefined;
    return key;
  });
  if (!claimed) return;
  let sent = false;
  try {
    const answer = await $.mcp.call(e.tool.slice('mcp__'.length, -'__check_in'.length), 'check_in', {
      run_id: runId,
      ...(typeof e.workspace === 'string' ? { workspace: e.workspace } : {}),
      client_session: session,
    });
    sent = answer.isError !== true;
  } finally {
    if (!sent) await update($, sessionSentFor, (current) => (current === key ? null : current));
  }
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The JSON in a text, or null. */
const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/**
 * The `data` of an Atome tool's `{ data, errors }` answer, whatever shape the engine hands the
 * hook an MCP result in: the JSON text itself, content blocks (bare or under `content`), the
 * server's `structuredContent`, or the envelope as is.
 */
const dataOf = (result: unknown, text?: string): Record<string, unknown> | null => {
  const candidates: unknown[] = [result];
  if (typeof result === 'string') candidates.push(parsed(result));
  const blocks = Array.isArray(result)
    ? result
    : isObject(result) && Array.isArray(result.content)
      ? result.content
      : [];
  for (const block of blocks) {
    if (isObject(block) && typeof block.text === 'string') candidates.push(parsed(block.text));
  }
  if (isObject(result)) candidates.push(result.structuredContent);
  if (text !== undefined) candidates.push(parsed(text));
  for (const candidate of candidates) {
    if (isObject(candidate) && isObject(candidate.data)) return candidate.data;
  }
  return null;
};

/** The record in a read or an update: `data.record`, or `data` itself. */
const recordOf = (data: Record<string, unknown>) => (isObject(data.record) ? data.record : data);

const stringOf = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);

/** A stored status as a label: `in_progress` → `In progress`. */
export const statusLabel = (status: string) => {
  const words = status.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** `text` in at most `max` characters, counted by code point, ending in `…` when cut. */
export const cut = (text: string, max: number) => {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, Math.max(1, max - 1)).join('').trimEnd()}…`;
};

/** The title's share of the band: what the row leaves it, never under 16 characters nor over 60. */
const titleBudget = (columns: number, rest: string) =>
  Math.min(60, Math.max(16, columns - Array.from(rest).length));

const titleOf = (data: Record<string, unknown>): string | null => {
  for (const key of ['title', 'name']) {
    if (typeof data[key] === 'string' && data[key] !== '') return String(data[key]);
  }
  return isObject(data.record) ? titleOf(data.record) : null;
};

export const register: Register = (on) => {
  on('prompt.submit', async ($, e, next) => {
    // A failure only costs the run its clock: the prompt goes on.
    await noteSessionStart($, e).catch(() => undefined);
    return next(e);
  });

  // No `.catch` falling back to `next(e)` on these two: a throw after the tool ran would run it a
  // second time (a check-in twice, an email sent twice). What follows `next` is wrapped instead.
  on('tool.call', { tool: ATOME_TOOL }, async ($, e, next) => {
    // The call goes on exactly as the model wrote it: auto mode refuses one a hook changed.
    const ran = await next(e);
    if (ran.deny !== undefined || ran.isError === true) return ran;
    try {
      const data = dataOf(ran.result, ran.text);
      if (data === null) return ran;
      const record = recordOf(data);
      if (e.tool.endsWith('__read_record') && typeof data.atome_url === 'string') {
        const link = data.atome_url;
        const status = stringOf(record.status);
        await update($, workOn, (current): WorkOn =>
          current?.link === link
            ? { ...current, status: status ?? current.status }
            : {
                link,
                title: titleOf(data),
                recordId: stringOf(record.id),
                status,
                runId: null,
                runUrl: null,
                left: 0,
              },
        );
      }
      // The session moved the record: the band follows its status, as the call set it.
      if (e.tool.endsWith('__update_record')) {
        const input: Record<string, unknown> = { ...e };
        const status = isObject(input.fields) ? stringOf(input.fields.status) : null;
        const id = stringOf(input.record_id);
        if (status !== null && id !== null) {
          await update($, workOn, (current) =>
            current !== null && current.recordId === id ? { ...current, status } : current,
          );
        }
      }
      if (e.tool.endsWith('__check_in') && typeof data.run_id === 'string') {
        const runId = data.run_id;
        const left = isObject(data.contributions) && typeof data.contributions.left === 'number'
          ? data.contributions.left
          : 0;
        const runUrl = stringOf(data.run_url);
        await update($, workOn, (current) =>
          current === null
            ? null
            : { ...current, runId, runUrl: runUrl ?? current.runUrl, left: current.left + left },
        );
        await sendSession($, e, runId);
      }
    } catch {
      // The band misses this update; the tool's answer stands.
    }
    return ran;
  });

  // Checking in is the model's to do, and it forgets: the first Atome call of a session that hasn't
  // checked in says so, once, where only the model reads it.
  on('tool.call', { tool: ANY_ATOME_TOOL }, async ($, e, next) => {
    const isCheckIn = e.tool.endsWith('__check_in');
    // Claimed before the call, so two first calls in parallel can't both carry it.
    let claimed = false;
    if (!isCheckIn) {
      try {
        if (!(await read($, hasCheckedIn))) {
          await update($, wasReminded, (was) => {
            claimed = !was;
            return true;
          });
        }
      } catch {
        claimed = false;
      }
    }
    const ran = await next(e);
    try {
      if (isCheckIn) {
        if (ran.deny === undefined && ran.isError !== true) await update($, hasCheckedIn, () => true);
        return ran;
      }
      // A refused or failed call keeps the reminder for the next one.
      if (claimed && (ran.deny !== undefined || ran.isError === true)) {
        await update($, wasReminded, () => false);
        return ran;
      }
    } catch {
      return ran;
    }
    if (!claimed || ran.deny !== undefined) return ran;
    return { ...ran, context: [...(ran.context ?? []), CHECK_IN_REMINDER] };
  });

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const current = await read($, workOn);
    if (e.props.hasSurvey || current === null || (await read($, isHidden))) return next(e);

    const { Box, Button, Link, Text } = $.ui.resolve(e);
    const status = current.status === null ? '' : ` · ${statusLabel(current.status)}`;
    const run =
      current.runId === null
        ? 'not checked in yet'
        : current.left > 0
          ? `checked in, ${current.left} result${current.left === 1 ? '' : 's'} left`
          : 'checked in';
    const title = cut(
      current.title ?? 'the record',
      titleBudget(e.props.bodyColumns, `Atome · ${status} · ${run}  Hide`),
    );
    return (
      <Box>
        <Text dimColor>Atome · </Text>
        <Link href={current.link} label={title} />
        <Text dimColor>{status} · </Text>
        {current.runUrl === null ? (
          <Text dimColor>{run}</Text>
        ) : (
          <Link href={current.runUrl} label={run} />
        )}
        <Text> </Text>
        <Button key="hide" label="Hide" onPress={() => update($, isHidden, () => true)} />
      </Box>
    );
  });
};
