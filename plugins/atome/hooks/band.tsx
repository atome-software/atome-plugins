import { atom, read, update } from 'claude-code';
import type { Register } from 'claude-code';

import type { WorkOn } from '../types';

// The band above the prompt: which Atome record this session works on, with a link to it.
// It reads the Atome tools' own results (read_record, check_in); it calls nothing and sends nothing.
const workOn = atom({ plugin: 'atome', key: 'workOn' } as const, null);
const isHidden = atom({ plugin: 'atome', key: 'isHidden' } as const, false);

/** The Atome MCP server's tools, whatever name the session gave the server. */
const ATOME_TOOL = /^mcp__.*atome.*__(read_record|check_in)$/;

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
  on('tool.call', { tool: ATOME_TOOL }, async ($, e, next) => {
    const ran = await next(e);
    if (ran.deny !== undefined || ran.isError === true) return ran;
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
    return ran;
  }).catch(($, e, next) => next(e));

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
