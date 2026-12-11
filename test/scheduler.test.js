// Red/green TDD: scheduler — persistent task queue for scheduled sending.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { fs } from '../src/deps.js';
import { createScheduler } from '../src/scheduler.js';

// OS temp dir: '/tmp' does not exist on Windows.
const mkdtemp = async () => await fs.mkdtemp(tmpdir() + '/dss-sched-');

function manualTimers() {
  const jobs = new Map();
  let seq = 0;
  return {
    setTimeoutAt: (fn) => { const id = ++seq; jobs.set(id, fn); return id; },
    clearTimeout: (id) => jobs.delete(id),
    async runAll() {
      for (const fn of [...jobs.values()]) await fn();
      jobs.clear();
    },
    get size() { return jobs.size; },
  };
}

const fakeClock = (start = 1_000_000) => {
  let t = start;
  return { now: () => t, advance: (ms) => { t += ms; } };
};

test('schedule persists items to tasks.json (conversationId + model kept)', async () => {
  const dir = await mkdtemp();
  const sched = await createScheduler({
    dataDir: dir, clock: fakeClock(), timers: manualTimers(), deliver: async () => {},
  });
  const item = await sched.schedule({
    content: 'hello\n  indented', sendAt: 5_000, conversationId: 'sess-1', model: { provider: 'p', model: 'm' },
  });
  assert.equal(item.content, 'hello\n  indented');
  assert.equal(item.conversationId, 'sess-1');
  assert.deepEqual(item.model, { provider: 'p', model: 'm' });
  const raw = JSON.parse(await fs.readFile(`${dir}/tasks.json`, 'utf8'));
  assert.equal(raw.items.length, 1);
  assert.equal(raw.items[0].conversationId, 'sess-1');
  await sched.dispose();
});

test('restore after restart: overdue item is re-delivered (补发) on tick', async () => {
  const dir = await mkdtemp();
  const clock = fakeClock();
  const delivered = [];
  const s1 = await createScheduler({ dataDir: dir, clock, timers: manualTimers(), deliver: async (it) => delivered.push(it) });
  await s1.schedule({ content: '重启后补发', sendAt: 10_000, conversationId: 'sess-1' });
  await s1.dispose();

  clock.advance(20_000); // now overdue
  const s2 = await createScheduler({ dataDir: dir, clock, timers: manualTimers(), deliver: async (it) => delivered.push(it) });
  await s2.tick();
  assert.equal(delivered.length, 1, 'overdue item delivered after restart');
  assert.equal(delivered[0].content, '重启后补发');
  assert.equal((await fs.readFile(`${dir}/tasks.json`, 'utf8')).match(/重启后补发/) ? true : false, false, 'delivered item removed from disk');
  await s2.dispose();
});

test('cancel removes a pending item (returns true/false)', async () => {
  const dir = await mkdtemp();
  const sched = await createScheduler({ dataDir: dir, clock: fakeClock(), timers: manualTimers(), deliver: async () => {} });
  const it = await sched.schedule({ content: 'x', sendAt: 9_000, conversationId: 's' });
  assert.equal(await sched.cancel(it.id), true);
  assert.equal(await sched.cancel(it.id), false);
  assert.equal(sched.list().length, 0);
  await sched.dispose();
});

test('list sorts by sendAt ascending; deliver fires in sendAt order', async () => {
  const dir = await mkdtemp();
  const clock = fakeClock();
  const order = [];
  const sched = await createScheduler({ dataDir: dir, clock, timers: manualTimers(), deliver: async (it) => order.push(it.content) });
  await sched.schedule({ content: 'b', sendAt: 8_000, conversationId: 's' });
  await sched.schedule({ content: 'a', sendAt: 3_000, conversationId: 's' });
  await sched.schedule({ content: 'c', sendAt: 9_000, conversationId: 's' });
  assert.deepEqual(sched.list().map((i) => i.content), ['a', 'b', 'c'], 'list sorted ascending by sendAt');
  clock.advance(10_000);
  await sched.tick();
  assert.deepEqual(order, ['a', 'b', 'c'], 'delivered in sendAt order');
  await sched.dispose();
});

test('NO_LIVE_AGENT keeps the ORIGINAL due time (resend on session recovery)', async () => {
  const dir = await mkdtemp();
  const clock = fakeClock();
  let attempts = 0;
  const sched = await createScheduler({
    dataDir: dir, clock, timers: manualTimers(),
    deliver: async () => { attempts++; const e = new Error('no live'); e.code = 'NO_LIVE_AGENT'; throw e; },
  });
  const it = await sched.schedule({ content: 'keep', sendAt: 5_000, conversationId: 's' });
  clock.advance(6_000);
  await sched.tick();
  assert.equal(attempts, 1);
  assert.equal(sched.list()[0].sendAt, 5_000, 'original due time preserved');
  assert.equal(sched.list()[0].id, it.id);
  await sched.dispose();
});

test('NO_LIVE_AGENT polls on an interval instead of spinning at zero delay', async () => {
  const dir = await mkdtemp();
  const clock = fakeClock();
  let attempts = 0;
  const sched = await createScheduler({
    dataDir: dir, clock, timers: manualTimers(), noAgentRetryMs: 5_000,
    deliver: async () => { attempts++; const e = new Error('no live'); e.code = 'NO_LIVE_AGENT'; throw e; },
  });
  await sched.schedule({ content: 'ping', sendAt: 5_000, conversationId: 's' });
  clock.advance(6_000); // now = 1_006_000, task overdue
  await sched.tick();
  assert.equal(attempts, 1);
  assert.equal(sched.list()[0].retryAt, 1_011_000, 'next poll armed 5s ahead');

  // an immediate second tick must NOT re-deliver (this is the hot-loop bug)
  await sched.tick();
  assert.equal(attempts, 1, 'no retry before the poll interval elapses');

  clock.advance(5_000);
  await sched.tick();
  assert.equal(attempts, 2, 'poll fires once the interval passed');
  assert.equal(sched.list()[0].sendAt, 5_000, 'due time still the original one');
  await sched.dispose();
});

test('other errors re-queue with bounded backoff', async () => {
  const dir = await mkdtemp();
  const clock = fakeClock(0);
  let attempts = 0;
  const sched = await createScheduler({
    dataDir: dir, clock, timers: manualTimers(),
    deliver: async () => { attempts++; throw new Error('boom'); },
  });
  await sched.schedule({ content: 'retry', sendAt: 1_000, conversationId: 's' });
  clock.advance(2_000);
  await sched.tick();
  assert.equal(attempts, 1);
  const again = sched.list()[0];
  assert.ok(again.sendAt > 2_000, 'due time pushed into the future (backoff)');
  assert.equal(again.attempts, 1);
  await sched.dispose();
});

test('restore resets retry state (a stale attempt count must not inherit a 5-minute ceiling)', async () => {
  const dir = await mkdtemp();
  await fs.writeFile(`${dir}/tasks.json`, JSON.stringify({
    items: [{ id: 'task-1-5000', content: 'old', sendAt: 5_000, conversationId: 's', attempts: 900, retryAt: 12_345, lastError: 'no live' }],
  }), 'utf8');
  const sched = await createScheduler({ dataDir: dir, clock: fakeClock(1_000_000), timers: manualTimers(), deliver: async () => {} });
  const item = sched.list()[0];
  assert.equal(item.attempts, 0, 'fresh backoff after a restart');
  assert.equal(item.retryAt, 0, 'stale poll deadline dropped');
  assert.equal(item.sendAt, 5_000, 'due time preserved');
  await sched.dispose();
});

test('WAKE_UNAVAILABLE (host services not wired yet) polls like a missing agent', async () => {
  const dir = await mkdtemp();
  const clock = fakeClock();
  let attempts = 0;
  const sched = await createScheduler({
    dataDir: dir, clock, timers: manualTimers(), noAgentRetryMs: 5_000,
    deliver: async () => { attempts++; const e = new Error('no agents yet'); e.code = 'WAKE_UNAVAILABLE'; throw e; },
  });
  await sched.schedule({ content: 'boot race', sendAt: 5_000, conversationId: 's' });
  clock.advance(6_000);
  await sched.tick();
  assert.equal(attempts, 1);
  assert.equal(sched.list()[0].retryAt, 1_011_000, 'polled, not backed off');
  await sched.dispose();
});

test('cancel during an in-flight delivery answers true and drops the task (no retry, no injection)', async () => {
  const dir = await mkdtemp();
  const clock = fakeClock();
  let markStarted;
  const started = new Promise((resolve) => { markStarted = resolve; });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const sched = await createScheduler({
    dataDir: dir, clock, timers: manualTimers(),
    deliver: async (item, hooks) => {
      markStarted();           // the scheduler has claimed the item by now
      await gate;              // a wake / idle wait takes time
      if (hooks?.isCancelled?.()) {
        const err = new Error('任务已取消');
        err.code = 'CANCELLED';
        throw err;
      }
      throw new Error('must not reach delivery');
    },
  });
  const item = await sched.schedule({ content: 'cancel me', sendAt: 5_000, conversationId: 's' });
  clock.advance(6_000);
  const tick = sched.tick();  // delivery claimed the task, awaiting the gate
  await started;

  assert.equal(await sched.cancel(item.id), true, 'cancel answers true for an in-flight task');

  release();
  await tick;
  assert.equal(sched.list().length, 0, 'task dropped instead of re-queued');
  assert.equal(JSON.parse(await fs.readFile(`${dir}/tasks.json`, 'utf8')).items.length, 0, 'queue file stays empty');
  await sched.dispose();
});

test('schedule validates content and sendAt', async () => {
  const dir = await mkdtemp();
  const sched = await createScheduler({ dataDir: dir, clock: fakeClock(), timers: manualTimers(), deliver: async () => {} });
  await assert.rejects(() => sched.schedule({ content: '  ', sendAt: 5 }), /内容/);
  await assert.rejects(() => sched.schedule({ content: 'x' }), /sendAt/);
  await sched.dispose();
});

test('arms a real timer for the next due item and disposes cleanly', async () => {
  const dir = await mkdtemp();
  const timers = manualTimers();
  const sched = await createScheduler({ dataDir: dir, clock: fakeClock(), timers, deliver: async () => {} });
  await sched.schedule({ content: 'x', sendAt: 5_000, conversationId: 's' });
  assert.equal(timers.size, 1, 'one timer armed');
  await sched.dispose();
  assert.equal(timers.size, 0, 'timer cleared on dispose');
});
