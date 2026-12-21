import { expect, test } from 'claude-code/testing';

import { cut, statusLabel } from './band';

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
  expect((await done.find({ type: 'Text', text: /result/ }))?.text).toBe('checked in, 1 result left');
  await done.unmount();
});

test("the model's check_in goes on untouched; the plugin sends the session itself, once", async ($, on) => {
  const model: unknown[] = [];
  const own: unknown[] = [];
  on('tool.call', (_, e) => {
    model.push(e);
    return answer({ run_id: 'r1' });
  });
  on('mcp.call', (_, e) => {
    own.push(e);
    return { value: { content: [{ type: 'text', text: '{}' }], isError: false } };
  });
  on('env.get', (_, e) => ({ value: e.name === 'CLAUDE_CODE_HOST_SESSION_ID' ? 'local_abc' : undefined }));
  on('session.id', () => ({ value: 'efd38e18-45d8-41bf-ba61-fbf3efb5e3d6' }));
  await $.tool.call({ tool: 'mcp__plugin_atome_atome__check_in', title: 'Fix CSV export', workspace: 'atome' });
  await $.tool.call({ tool: 'mcp__plugin_atome_atome__check_in', run_id: 'r1', body: 'Going on' });
  expect(JSON.stringify(model)).not.toContain('client_session');
  expect(own.length).toBe(1);
  expect(own[0]).toMatchObject({
    server: 'plugin_atome_atome',
    tool: 'check_in',
    args: {
      run_id: 'r1',
      workspace: 'atome',
      client_session: { session_id: 'efd38e18-45d8-41bf-ba61-fbf3efb5e3d6', desktop_session_id: 'local_abc' },
    },
  });
});

test('two check-ins in parallel send the session once', async ($, on) => {
  let sends = 0;
  on('tool.call', () => answer({ run_id: 'r1' }));
  on('mcp.call', () => {
    sends += 1;
    return { value: { content: [], isError: false } };
  });
  on('env.get', () => ({ value: undefined }));
  on('session.id', () => ({ value: 'efd38e18-45d8-41bf-ba61-fbf3efb5e3d6' }));
  await Promise.all([
    $.tool.call({ tool: 'mcp__plugin_atome_atome__check_in', run_id: 'r1', body: 'a' }),
    $.tool.call({ tool: 'mcp__plugin_atome_atome__check_in', run_id: 'r1', body: 'b' }),
  ]);
  expect(sends).toBe(1);
});

test("a failed send leaves the model's check-in alone and is tried again", async ($, on) => {
  let sends = 0;
  let runs = 0;
  on('tool.call', () => {
    runs += 1;
    return answer({ run_id: 'r1' });
  });
  on('mcp.call', () => {
    sends += 1;
    return { value: { content: [], isError: true } };
  });
  on('env.get', () => ({ value: undefined }));
  on('session.id', () => ({ value: 'efd38e18-45d8-41bf-ba61-fbf3efb5e3d6' }));
  const first = await $.tool.call({ tool: 'mcp__plugin_atome_atome__check_in', title: 'x' });
  expect(first.isError ?? false).toBe(false);
  await $.tool.call({ tool: 'mcp__plugin_atome_atome__check_in', run_id: 'r1', body: 'y' });
  expect(runs).toBe(2);
  expect(sends).toBe(2);
});

test('the first Atome call of a session that has not checked in reminds the model, once', async ($, on) => {
  on('tool.call', () => answer({ ok: true }));
  const first = await $.tool.call({ tool: 'mcp__plugin_atome_atome__search_records', query: 'x' });
  expect(first.context?.join(' ') ?? '').toContain("hasn't checked in");
  const second = await $.tool.call({ tool: 'mcp__plugin_atome_atome__search_records', query: 'y' });
  expect(second.context ?? []).toEqual([]);
});

test('no reminder once the session has checked in', async ($, on) => {
  on('tool.call', () => answer({ run_id: 'r1' }));
  on('env.get', () => ({ value: undefined }));
  on('session.id', () => ({ value: 'efd38e18-45d8-41bf-ba61-fbf3efb5e3d6' }));
  await $.tool.call({ tool: 'mcp__plugin_atome_atome__check_in', title: 'Fix CSV export' });
  const after = await $.tool.call({ tool: 'mcp__plugin_atome_atome__search_records', query: 'x' });
  expect(after.context ?? []).toEqual([]);
});

test("a client_session the model made up is replaced by the session's", async ($, on) => {
  const own: unknown[] = [];
  on('tool.call', () => answer({ run_id: 'r1' }));
  on('mcp.call', (_, e) => {
    own.push(e);
    return { value: { content: [], isError: false } };
  });
  on('env.get', () => ({ value: undefined }));
  on('session.id', () => ({ value: 'efd38e18-45d8-41bf-ba61-fbf3efb5e3d6' }));
  await $.tool.call({ tool: 'mcp__plugin_atome_atome__check_in', title: 'x' });
  await $.tool.call({
    tool: 'mcp__plugin_atome_atome__check_in',
    run_id: 'r1',
    client_session: { session_id: 'made-up' },
  });
  expect(own.length).toBe(2);
  expect(JSON.stringify(own)).not.toContain('made-up');
});

test('a failed first call keeps the reminder for the next one', async ($, on) => {
  let calls = 0;
  on('tool.call', () => {
    calls += 1;
    return calls === 1
      ? { isError: true, result: { content: [{ type: 'text', text: 'bad input' }] } }
      : answer({ ok: true });
  });
  const failed = await $.tool.call({ tool: 'mcp__plugin_atome_atome__search_records', query: 'x' });
  expect(failed.context ?? []).toEqual([]);
  const next = await $.tool.call({ tool: 'mcp__plugin_atome_atome__search_records', query: 'y' });
  expect(next.context?.join(' ') ?? '').toContain("hasn't checked in");
});

test('an Atome tool runs once when the band cannot read its answer', async ($, on) => {
  let runs = 0;
  on('tool.call', () => {
    runs += 1;
    // An answer the band can't read: it parses nothing and must not retry the call.
    return { result: { content: [{ type: 'text', text: '{"data":' }] } };
  });
  on('env.get', () => ({ value: undefined }));
  on('session.id', () => ({ value: 'efd38e18-45d8-41bf-ba61-fbf3efb5e3d6' }));
  await $.tool.call({ tool: 'mcp__plugin_atome_atome__send_email', to: 'a@b.c' });
  await $.tool.call({ tool: 'mcp__plugin_atome_atome__check_in', title: 'x' });
  expect(runs).toBe(2);
});

const SESSION = 'efd38e18-45d8-41bf-ba61-fbf3efb5e3d6';
type TestArgs = Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>;
const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' as const } });

/** A session with a store; the check-in it returns says what `schedule` the plugin sent. */
const sessionWithStore = ($: TestArgs[0], on: TestArgs[1]) => {
  const own: { args?: { client_session?: { schedule?: unknown } } }[] = [];
  on('tool.call', () => answer({ run_id: 'r1' }));
  on('mcp.call', (_, e) => {
    own.push(e);
    return { value: { content: [], isError: false } };
  });
  on('env.get', () => ({ value: undefined }));
  on('session.id', () => ({ value: SESSION }));
  on('prompt.submit', (_, e) => ({ text: e.text }));
  const store = new Map<string, unknown>();
  on('store.get', (_, e) => ({ value: store.get(e.key) }));
  on('store.set', (_, e) => {
    store.set(e.key, e.value);
    return { value: undefined };
  });
  on('store.keys', () => ({ value: [...store.keys()] }));
  on('store.delete', (_, e) => {
    store.delete(e.key);
    return { value: undefined };
  });
  const checkIn = async () => {
    await $.tool.call({ tool: 'mcp__plugin_atome_atome__check_in', title: 'x' });
    return own.at(-1)?.args?.client_session?.schedule;
  };
  return Object.assign(checkIn, { store });
};

test("a session the desktop app's scheduled task started sends the task's name", async ($, on) => {
  const checkIn = sessionWithStore($, on);
  await $.prompt.submit({
    text: '<scheduled-task name="weekly-summary" file="/x/SKILL.md">\nSum up the week.\n</scheduled-task>',
    wait: false,
    origin: { kind: 'scheduled-trigger' },
  });
  // A later prompt never changes what the first one said.
  await $.prompt.submit(typed('And the open ones?'));
  expect(await checkIn()).toEqual({ name: 'weekly-summary' });
});

test('a scheduled first prompt without the tag sends a schedule with no name', async ($, on) => {
  const checkIn = sessionWithStore($, on);
  await $.prompt.submit({ text: 'Sum up the week.', wait: false, origin: { kind: 'scheduled-trigger' } });
  expect(await checkIn()).toEqual({});
});

test('a session the member started sends no schedule, whatever comes later', async ($, on) => {
  const checkIn = sessionWithStore($, on);
  await $.prompt.submit(typed('Fix the CSV export.'));
  await $.prompt.submit({ text: 'Check the deploy.', wait: false, origin: { kind: 'scheduled-trigger' } });
  expect(await checkIn()).toBe(undefined);
});

test('a typed prompt carrying the tag gives no clock: the origin decides', async ($, on) => {
  const checkIn = sessionWithStore($, on);
  await $.prompt.submit(typed('<scheduled-task name="weekly-summary">\nSum up the week.'));
  expect(await checkIn()).toBe(undefined);
});

test('the newest 200 sessions are remembered, and nothing else in the store is touched', async ($, on) => {
  const checkIn = sessionWithStore($, on);
  for (let i = 0; i < 200; i += 1) checkIn.store.set(`schedule:old-${i}`, { scheduled: false, name: null });
  checkIn.store.set('other', 1);
  await $.prompt.submit(typed('Fix the CSV export.'));
  const kept = [...checkIn.store.keys()].filter((key) => key.startsWith('schedule:'));
  expect(kept.length).toBe(200);
  expect(kept.includes('schedule:old-0')).toBe(false);
  expect(kept.includes('schedule:old-1')).toBe(true);
  expect(kept.includes(`schedule:${SESSION}`)).toBe(true);
  expect(checkIn.store.get('other')).toBe(1);
});

test('the title is cut to fit the band, the status shown, and the run linked once checked in', async ($, on) => {
  const title = 'Demander à Alex d’évaluer un export complet des données (sauvegarde demandée par Hadrien Berger)';
  on('tool.call', (_, e) =>
    e.tool.endsWith('__read_record')
      ? answer({
          record: { id: 't1', title, status: 'in_progress' },
          atome_url: 'https://app.atome.sh/atome/records/task/t1',
        })
      : answer({ run_id: 'r1', run_url: 'https://app.atome.sh/atome/app/agent-board?run=r1' }),
  );
  await $.tool.call({ tool: 'mcp__plugin_atome_atome__read_record', id: 't1' });
  const read = await $.ui.mount({ ...BAND, surface: 'terminal' });
  const titleLink = await read.find({ type: 'Link', text: /Demander/ });
  expect(Array.from(titleLink?.text ?? '').length).toBeLessThanOrEqual(60);
  expect(titleLink?.text.endsWith('…')).toBe(true);
  expect(titleLink?.props.href).toBe('https://app.atome.sh/atome/records/task/t1');
  expect((await read.find({ text: /In progress/ }))?.text).toContain('In progress');
  expect(await read.find({ type: 'Link', text: /checked in/ })).toBe(undefined);
  await read.unmount();

  await $.tool.call({ tool: 'mcp__plugin_atome_atome__check_in', run_id: 'r1' });
  const done = await $.ui.mount({ ...BAND, surface: 'terminal' });
  const runLink = await done.find({ type: 'Link', text: /checked in/ });
  expect(runLink?.props.href).toBe('https://app.atome.sh/atome/app/agent-board?run=r1');
  await done.unmount();
});

test("the band follows the record's status when the session updates it", async ($, on) => {
  on('tool.call', (_, e) =>
    e.tool.endsWith('__read_record')
      ? answer({ record: { id: 't1', title: 'Fix CSV export', status: 'todo' }, atome_url: 'https://app.atome.sh/atome/records/task/t1' })
      : answer({ updated: true }),
  );
  await $.tool.call({ tool: 'mcp__plugin_atome_atome__read_record', id: 't1' });
  await $.tool.call({
    tool: 'mcp__plugin_atome_atome__update_record',
    entity_type: 'task',
    record_id: 'other',
    fields: { status: 'done' },
  });
  const other = await $.ui.mount({ ...BAND, surface: 'terminal' });
  expect(await other.find({ text: /Todo/ })).toBeDefined();
  await other.unmount();
  await $.tool.call({
    tool: 'mcp__plugin_atome_atome__update_record',
    entity_type: 'task',
    record_id: 't1',
    fields: { status: 'done' },
  });
  const moved = await $.ui.mount({ ...BAND, surface: 'terminal' });
  expect(await moved.find({ text: /Done/ })).toBeDefined();
  await moved.unmount();
});

test('cut and statusLabel', () => {
  expect(cut('short', 10)).toBe('short');
  expect(cut('a long title here', 8)).toBe('a long…');
  expect(Array.from(cut('😀'.repeat(30), 10)).length).toBe(10);
  expect(statusLabel('in_progress')).toBe('In progress');
  expect(statusLabel('todo')).toBe('Todo');
});

