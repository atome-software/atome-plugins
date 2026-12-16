import { atom, read, update } from 'claude-code';
import type { EngineInterface, Register } from 'claude-code';

import type { WorkOn } from '../types';

// The band above the prompt: which Atome record this session works on, with a link to it.
// It reads the Atome tools' own results (read_record, check_in); it calls nothing of its own.
// Two more things ride on the Atome calls the session makes: check_in carries where this session
// lives (for the board's "View in Claude"), and the first Atome call of a session that hasn't
// checked in reminds the model to.
const workOn = atom({ plugin: 'atome', key: 'workOn' } as const, null);
const isHidden = atom({ plugin: 'atome', key: 'isHidden' } as const, false);
const hasCheckedIn = atom({ plugin: 'atome', key: 'hasCheckedIn' } as const, false);
const wasReminded = atom({ plugin: 'atome', key: 'wasReminded' } as const, false);

/** The Atome MCP server's tools, whatever name the session gave the server. */
const ATOME_TOOL = /^mcp__.*atome.*__(read_record|check_in)$/i;
const ANY_ATOME_TOOL = /^mcp__.*atome.*__/i;

const CHECK_IN_REMINDER =
  "Atome: this session hasn't checked in on the member's agent board. If the Atome connector " +
  'offers check_in, call it now (the atome-board skill): a title, the goal, and the record this ' +
  'work is about.';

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
  return {
    session_id: sessionId,
    ...(desktop ? { desktop_session_id: desktop } : {}),
    ...(web ? { remote_session_id: web } : {}),
  };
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

const titleOf = (data: Record<string, unknown>): string | null => {
  for (const key of ['title', 'name']) {
    if (typeof data[key] === 'string' && data[key] !== '') return String(data[key]);
  }
  return isObject(data.record) ? titleOf(data.record) : null;
};

export const register: Register = (on) => {
  // No `.catch` falling back to `next(e)` on these two: a throw after the tool ran would run it a
  // second time (a check-in twice, an email sent twice). What follows `next` is wrapped instead.
  on('tool.call', { tool: ATOME_TOOL }, async ($, e, next) => {
    let input = e;
    if (e.tool.endsWith('__check_in')) {
      // Always ours, never the model's: a value it made up would open a session that doesn't exist.
      const { client_session: _fromModel, ...args } = { client_session: undefined, ...e };
      const session = await clientSession($);
      // Built apart, not as a literal in the call: TypeScript's excess-property check would refuse
      // a key the tool's declared schema doesn't list yet.
      const withSession = session === null ? args : { ...args, client_session: session };
      input = withSession;
    }
    const ran = await next(input);
    if (ran.deny !== undefined || ran.isError === true) return ran;
    try {
      const data = dataOf(ran.result, ran.text);
      if (data === null) return ran;
      if (e.tool.endsWith('__read_record') && typeof data.atome_url === 'string') {
        const link = data.atome_url;
        await update($, workOn, (current): WorkOn =>
          current?.link === link
            ? current
            : { link, title: titleOf(data), runId: null, left: 0 },
        );
      }
      if (e.tool.endsWith('__check_in') && typeof data.run_id === 'string') {
        const runId = data.run_id;
        const left = isObject(data.contributions) && typeof data.contributions.left === 'number'
          ? data.contributions.left
          : 0;
        await update($, workOn, (current) =>
          current === null ? null : { ...current, runId, left: current.left + left },
        );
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
            if (!was) claimed = true;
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
    const state = current.runId === null ? 'not checked in yet' : current.left > 0 ? `${current.left} result(s) left` : 'checked in';
    return (
      <Box>
        <Text dimColor>Atome · </Text>
        <Link href={current.link} label={current.title ?? 'the record'} />
        <Text dimColor> · {state} </Text>
        <Button key="hide" label="Hide" onPress={() => update($, isHidden, () => true)} />
      </Box>
    );
  });
};
