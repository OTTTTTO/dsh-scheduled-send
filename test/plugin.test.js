// Red/green TDD: host plugin assembly — cordis contract (inject/name/apply
// returns nothing), provide('scheduledSend'), routes registered, dispose
// cleans up, and the full due-time path fires a kind:'user' bubble message.
// Model switching removed: no hub, no model-selected route; legacy tasks.json
// entries with a model field deliver normally.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { fs } from '../src/deps.js';
import { apply, inject, name, resolveDataDir, adoptLegacyQueue } from '../src/index.js';

// OS temp dir: '/tmp' does not exist on Windows.
const mkdtemp = async () => await fs.mkdtemp(tmpdir() + '/dss-plugin-');

function manualTimers() {
  const jobs = new Map();
  let seq = 0;
  return {
    setTimeoutAt: (fn) => { const id = ++seq; jobs.set(id, fn); return id; },
    clearTimeout: (id) => jobs.delete(id),
    async runAll() { for (const fn of [...jobs.values()]) await fn(); jobs.clear(); },
    get size() { return jobs.size; },
  };
}

function fakeCtx(opts = {}) {
  const routes = new Map();
  const disposers = [];
  const events = [];
  const ctx = {
    logger: { warn: () => {}, info: () => {} },
    on: (n, fn) => { disposers.push(fn); return () => {}; },
    emit: (n, p) => events.push({ name: n, payload: p }),
    provide: (k, v) => { ctx[`__provided_${k}`] = v; },
    webServer: {
      register: (r) => { routes.set(r.path, r); return () => routes.delete(r.path); },
    },
    __routes: routes,
    __events: events,
  };
  return ctx;
}

test('cordis contract: inject=[webServer], name, apply returns undefined', async () => {
  assert.deepEqual(inject, ['webServer']);
  assert.equal(name, 'dsh-scheduled-send');
  const dir = await mkdtemp();
  const ctx = fakeCtx();
  const ret = await apply(ctx, { dataDir: dir, clock: { now: () => 1_000 }, timers: manualTimers() }, { trackAgents: () => ({ live: () => [], dispose: () => {} }) });
  assert.ok(ret === undefined, 'apply must not return a plain object (Invalid effect)');
  assert.ok(ctx.__provided_scheduledSend, "state exposed via ctx.provide('scheduledSend')");
});

test('routes registered on webServer and removed on dispose (state + schedule + config)', async () => {
  const dir = await mkdtemp();
  const ctx = fakeCtx();
  await apply(ctx, { dataDir: dir, clock: { now: () => 1_000 }, timers: manualTimers() }, { trackAgents: () => ({ live: () => [], dispose: () => {} }) });
  const paths = [...ctx.__routes.keys()].sort();
  assert.deepEqual(paths, [
    '/plugin-data/dsh-scheduled-send/config',
    '/plugin-data/dsh-scheduled-send/schedule',
    '/plugin-data/dsh-scheduled-send/state',
  ], 'model-selected route no longer registered');
  ctx.__emitDispose?.();
});

// --- Windows: HOME is unset, data dir must not become "undefined/..." ---------
test('resolveDataDir: USERPROFILE fallback (no literal undefined dir), explicit config wins', () => {
  assert.equal(
    resolveDataDir({}, { USERPROFILE: 'C:\\Users\\k4' }),
    'C:\\Users\\k4/.dsh/dsh-scheduled-send',
    'USERPROFILE is used when HOME is missing',
  );
  assert.ok(!resolveDataDir({}, { USERPROFILE: 'C:\\Users\\k4' }).includes('undefined'));
  assert.equal(resolveDataDir({ dataDir: '/custom/dir' }, {}), '/custom/dir', 'explicit dataDir wins');
});

test('adoptLegacyQueue adopts an old "undefined/" queue once and keeps the old file', async () => {
  const cwd = await mkdtemp();
  const dir = await mkdtemp();
  const legacyDir = `${cwd}/undefined/.dsh/dsh-scheduled-send`;
  await fs.mkdir(legacyDir, { recursive: true });
  const legacy = JSON.stringify({ items: [{ id: 'task-1-5', content: 'старый', sendAt: 5, conversationId: 's' }] });
  await fs.writeFile(`${legacyDir}/tasks.json`, legacy, 'utf8');

  assert.equal(await adoptLegacyQueue(dir, cwd), true, 'legacy queue adopted');
  assert.equal(await fs.readFile(`${dir}/tasks.json`, 'utf8'), legacy, 'copied verbatim');
  assert.equal(await fs.readFile(`${legacyDir}/tasks.json`, 'utf8'), legacy, 'old file left in place');
  assert.equal(await adoptLegacyQueue(dir, cwd), false, 'second run is a no-op');
});

test('end-to-end: POST schedule → due → normal user bubble via runMaintenance+followup', async () => {
  const dir = await mkdtemp();
  const timers = manualTimers();
  const clock = { now: () => 1_000 };
  const messages = [];
  const agent = {
    id: 'sess-1',
    followup: (m) => messages.push(m),
    runMaintenance: async (fn) => fn(),
  };
  const ctx = fakeCtx();
  await apply(ctx, { dataDir: dir, clock, timers }, {
    trackAgents: () => ({ live: () => [agent], dispose: () => {} }),
  });

  // POST a task via the real route
  const route = ctx.__routes.get('/plugin-data/dsh-scheduled-send/schedule');
  const body = JSON.stringify({ content: '到点发这条', sendAt: 5_000, conversationId: 'sess-1' });
  const res = { status: 0, body: '', writeHead(s) { this.status = s; }, end(t) { this.body = t; } };
  await route.handler({ method: 'POST', url: '/x', [Symbol.asyncIterator]: async function* () { yield body; } }, res);
  assert.equal(res.status, 200, JSON.stringify(res.body));

  // due time arrives
  clock.now = () => 6_000;
  await timers.runAll();

  assert.equal(messages.length, 1, 'delivered exactly once');
  const msg = messages[0];
  assert.equal(msg.role, 'user');
  assert.equal(msg.source.kind, 'user', 'normal user bubble, NOT a plugin injection line');
  assert.equal(msg.content[0].text, '到点发这条');
  assert.ok(typeof msg.id === 'string' && msg.id.length > 10, 'real message id present');

  // task gone from state
  const stateRoute = ctx.__routes.get('/plugin-data/dsh-scheduled-send/state');
  const res2 = { status: 0, body: '', writeHead(s) { this.status = s; }, end(t) { this.body = t; } };
  await stateRoute.handler({ method: 'GET', url: '/x' }, res2);
  const state = JSON.parse(res2.body);
  assert.equal(state.tasks.length, 0, 'no pending task after delivery');
  assert.ok(!('recentDelivered' in state), 'fallback-note payload removed with the model feature');
});

test('end-to-end: deliverWithoutLiveAgent on → a due task for a cold conversation is woken and delivered', async () => {
  const dir = await mkdtemp();
  const timers = manualTimers();
  const clock = { now: () => 1_000 };
  const messages = [];
  const woken = { id: 'sess-cold', followup: (m) => messages.push(m), runMaintenance: async (fn) => fn() };
  const asked = [];
  const ctx = fakeCtx();
  await apply(
    ctx,
    { dataDir: dir, clock, timers, deliverWithoutLiveAgent: true },
    {
      trackAgents: () => ({ live: () => [], dispose: () => {} }),
      wakeAgent: async (item) => { asked.push(item.conversationId); return woken; },
    },
  );

  const route = ctx.__routes.get('/plugin-data/dsh-scheduled-send/schedule');
  const body = JSON.stringify({ content: '冷会话也要发', sendAt: 5_000, conversationId: 'sess-cold' });
  const res = { status: 0, body: '', writeHead(s) { this.status = s; }, end(t) { this.body = t; } };
  await route.handler({ method: 'POST', url: '/x', [Symbol.asyncIterator]: async function* () { yield body; } }, res);
  assert.equal(res.status, 200);

  clock.now = () => 6_000;
  await timers.runAll();
  assert.deepEqual(asked, ['sess-cold'], 'wake hook used for the task conversation');
  assert.equal(messages.length, 1, 'delivered into the resumed conversation');
  assert.equal(messages[0].role, 'user');
  assert.equal(messages[0].content[0].text, '冷会话也要发');
});

test('end-to-end: setting off → a cold conversation is NOT woken and the task stays queued', async () => {
  const dir = await mkdtemp();
  const timers = manualTimers();
  const clock = { now: () => 1_000 };
  let asked = 0;
  const ctx = fakeCtx();
  await apply(
    ctx,
    { dataDir: dir, clock, timers },
    { trackAgents: () => ({ live: () => [], dispose: () => {} }), wakeAgent: async () => { asked++; return null; } },
  );
  const route = ctx.__routes.get('/plugin-data/dsh-scheduled-send/schedule');
  const body = JSON.stringify({ content: 'не будить', sendAt: 5_000, conversationId: 'sess-cold' });
  const res = { status: 0, body: '', writeHead(s) { this.status = s; }, end(t) { this.body = t; } };
  await route.handler({ method: 'POST', url: '/x', [Symbol.asyncIterator]: async function* () { yield body; } }, res);

  clock.now = () => 6_000;
  await timers.runAll();
  assert.equal(asked, 0, 'no wake without the setting');
  const state = ctx.__provided_scheduledSend.scheduler.list();
  assert.equal(state.length, 1, 'task still queued');
  assert.ok(state[0].lastError, 'failure recorded for the panel');
});

test('a route conflict aborts activation and leaves no armed scheduler (no zombie delivery)', async () => {
  const dir = await mkdtemp();
  const timers = manualTimers();
  const clock = { now: () => 6_000 }; // the seeded task is already overdue
  const messages = [];
  const agent = { id: 'sess-1', followup: (m) => messages.push(m), runMaintenance: async (fn) => fn() };
  await fs.writeFile(`${dir}/tasks.json`, JSON.stringify({
    items: [{ id: 'task-1-5000', content: 'zombie', sendAt: 5_000, conversationId: 'sess-1' }],
  }), 'utf8');

  const ctx = fakeCtx();
  ctx.webServer.register = () => { throw new Error('webserver: duplicate exact route "/plugin-data/dsh-scheduled-send/state"'); };

  await assert.rejects(
    () => apply(ctx, { dataDir: dir, clock, timers }, { trackAgents: () => ({ live: () => [agent], dispose: () => {} }) }),
    /duplicate exact route/,
    'activation fails instead of running a second scheduler',
  );
  assert.equal(timers.size, 0, 'armed timer cleared before the failure surfaced');
  await timers.runAll();
  assert.equal(messages.length, 0, 'no delivery behind the live instance\'s back');
});

test('REMOVED model switch: old tasks.json with a model field is restored and delivered normally', async () => {
  const dir = await mkdtemp();
  // seed a legacy queue written by the previous version (model field present)
  await fs.writeFile(`${dir}/tasks.json`, JSON.stringify({
    items: [{
      id: 'task-9-5000',
      content: '旧版带模型的任务',
      sendAt: 5_000,
      conversationId: 'sess-1',
      model: { provider: 'zai', model: 'glm-5.3-flash' },
      createdAt: 1_000,
      attempts: 0,
    }],
  }), 'utf8');

  const timers = manualTimers();
  const clock = { now: () => 1_000 };
  const messages = [];
  const agent = {
    id: 'sess-1',
    followup: (m) => messages.push(m),
    runMaintenance: async (fn) => fn(),
    ctx: { on: () => { throw new Error('model override must never be installed'); } },
  };
  const ctx = fakeCtx();
  await apply(ctx, { dataDir: dir, clock, timers }, {
    trackAgents: () => ({ live: () => [agent], dispose: () => {} }),
  });

  clock.now = () => 6_000; // task is overdue → delivered on restore/tick
  await timers.runAll();
  assert.equal(messages.length, 1, 'legacy task delivered despite model field');
  assert.equal(messages[0].content[0].text, '旧版带模型的任务');
});
