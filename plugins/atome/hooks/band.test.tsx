import { expect, test } from 'claude-code/testing';

const BAND = {
  plugin: 'atome',
  component: 'AbovePrompt',
  requestId: 'atome-band',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 3,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 3 },
    view: {},
  },
} as const;

const answer = (data: unknown) => ({
  result: { content: [{ type: 'text', text: JSON.stringify({ data, errors: [] }) }] },
});

// What the engine hands the hook for an MCP tool isn't pinned down: try each shape.
const SHAPES = {
  'content blocks under content': (envelope: string) => ({ content: [{ type: 'text', text: envelope }] }),
  'bare content blocks': (envelope: string) => [{ type: 'text', text: envelope }],
  'the JSON text': (envelope: string) => envelope,
} as const;

for (const [shape, wrap] of Object.entries(SHAPES)) {
  test(`the band reads read_record's answer given as ${shape}`, async ($, on) => {
    const envelope = JSON.stringify({
      data: { record: { title: 'Fix CSV export' }, atome_url: 'https://app.atome.sh/atome/records/task/t1' },
      errors: null,
    });
    on('tool.call', () => ({ result: wrap(envelope) }));
    await $.tool.call({ tool: 'mcp__plugin_atome_atome__read_record', id: 't1' });
    const band = await $.ui.mount({ ...BAND, surface: 'terminal' });
    expect((await band.find({ type: 'Text', text: /not checked in/ }))?.text).toContain('not checked in');
    await band.unmount();
  });
}

test('the band names the record read, then its check-in', async ($, on) => {
  on('tool.call', (_, e) =>
    e.tool.endsWith('__read_record')
      ? answer({ title: 'Fix CSV export', atome_url: 'https://app.atome.sh/atome/records/task/t1' })
      : answer({ run_id: 'r1', contributions: { left: 1 } }),
  );

  const empty = await $.ui.mount({ ...BAND, surface: 'terminal' });
  expect(await empty.find({ type: 'Text', text: /Atome/ })).toBe(undefined);
  await empty.unmount();

  await $.tool.call({ tool: 'mcp__plugin_atome_atome__read_record', id: 't1' });
  const read = await $.ui.mount({ ...BAND, surface: 'terminal' });
  expect((await read.find({ type: 'Text', text: /not checked in/ }))?.text).toContain('not checked in');
  await read.unmount();

  await $.tool.call({ tool: 'mcp__plugin_atome_atome__check_in', run_id: 'r1' });
  const done = await $.ui.mount({ ...BAND, surface: 'terminal' });
  expect((await done.find({ type: 'Text', text: /result/ }))?.text).toContain('1 result(s) left');
  await done.unmount();
});
