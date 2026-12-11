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

/** The `data` of an Atome tool's `{ data, errors }` answer, from an MCP result's text or as is. */
const dataOf = (result: unknown): Record<string, unknown> | null => {
  const content = isObject(result) && Array.isArray(result.content) ? result.content : null;
  const text = content?.find((block) => isObject(block) && typeof block.text === 'string');
  let envelope: unknown = result;
  if (isObject(text) && typeof text.text === 'string') {
    try {
      envelope = JSON.parse(text.text);
    } catch {
      return null;
    }
  }
  return isObject(envelope) && isObject(envelope.data) ? envelope.data : null;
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
    const data = dataOf(ran.result);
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
