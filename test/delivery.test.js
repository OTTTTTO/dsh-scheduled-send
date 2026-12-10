// Red/green TDD: delivery — due tasks become NORMAL user bubbles via the
// live agent (runMaintenance + followup with a kind:'user' source message).
// Model switching is REMOVED: legacy tasks carrying a model field deliver
// normally on the current model, field ignored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installAgentTracking, createFollowupDelivery, defaultCreateUserMessage } from '../src/delivery.js';

function mkCtx() {
  const listeners = new Map();
  return {
    on: (name, fn) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return () => listeners.get(name)?.delete(fn);
    },
    emit: (name, payload) => { for (const fn of listeners.get(name) || []) fn(payload); },
  };
}

function mkAgent(id, extra = {}) {
  const agent = {
    id,
    messages: [],
    runMaintenance: extra.runMaintenance || (async (fn) => fn()),
    ...extra,
  };
  if (!extra.followup) agent.followup = (m) => agent.messages.push(m);
  return agent;
}

test('installAgentTracking adopts agents created after load, drops them on dispose', () => {
  const ctx = mkCtx();
  const t = installAgentTracking(ctx);
  const a = mkAgent('sess-1');
  ctx.emit('agent/created', { agent: a });
  assert.equal(t.live().length, 1);
  ctx.emit('agent/disposed', { agent: a });
  assert.equal(t.live().length, 0, 'disposed agent no longer live');
  t.dispose();
});

test('defaultCreateUserMessage: real user-message shape (id + role user + via source)', () => {
  const m = defaultCreateUserMessage({
    content: [{ type: 'text', text: 'hi' }],
    source: { kind: 'user', via: 'dsh-scheduled-send' },
  });
  assert.equal(m.role, 'user', 'role user → renders as a normal user bubble');
  assert.ok(typeof m.id === 'string' && m.id.length > 10, 'has a fresh message id (UUID)');
  assert.deepEqual(m.content, [{ type: 'text', text: 'hi' }]);
  assert.equal(m.source.kind, 'user');
  assert.equal(m.source.via, 'dsh-scheduled-send');
  const m2 = defaultCreateUserMessage({ content: [], source: { kind: 'user' } });
  assert.notEqual(m.id, m2.id, 'fresh id per message');
});

test('deliver injects a kind:user message through runMaintenance+followup', async () => {
  const ctx = mkCtx();
  const tracking = installAgentTracking(ctx);
  const agent = mkAgent('sess-1');
  ctx.emit('agent/created', { agent });
  const deliver = createFollowupDelivery({ tracking });
  const ok = await deliver({ id: 't1', content: '到点内容', conversationId: 'sess-1' });
  assert.equal(ok, true);
  assert.equal(agent.messages.length, 1);
  const msg = agent.messages[0];
  assert.equal(msg.role, 'user');
  assert.equal(msg.source.kind, 'user', 'NOT plugin-source (that renders as an injected line, not a bubble)');
  assert.equal(msg.content[0].text, '到点内容');
});

test('deliver binds to the task conversationId, not just any live agent', async () => {
  const ctx = mkCtx();
  const tracking = installAgentTracking(ctx);
  const other = mkAgent('sess-other');
  const mine = mkAgent('sess-mine');
  ctx.emit('agent/created', { agent: other });
  ctx.emit('agent/created', { agent: mine });
  const deliver = createFollowupDelivery({ tracking });
  await deliver({ id: 't1', content: 'x', conversationId: 'sess-mine' });
  assert.equal(mine.messages.length, 1);
  assert.equal(other.messages.length, 0, 'wrong session untouched');
});

test('no live agent for the conversation → NO_LIVE_AGENT error keeps the task queued', async () => {
  const ctx = mkCtx();
  const tracking = installAgentTracking(ctx);
  ctx.emit('agent/created', { agent: mkAgent('sess-1') });
  const deliver = createFollowupDelivery({ tracking });
  await assert.rejects(
    () => deliver({ id: 't1', content: 'x', conversationId: 'sess-gone' }),
    (err) => err.code === 'NO_LIVE_AGENT',
  );
});

test('REMOVED model switch: legacy task.model field is IGNORED — plain delivery, no override, no error', async () => {
  const ctx = mkCtx();
  const tracking = installAgentTracking(ctx);
  const agent = mkAgent('sess-1');
  // legacy agents may still carry an agent/request-capable ctx — the removed
  // override must never be installed
  agent.ctx = { on: () => { throw new Error('no listener expected'); } };
  ctx.emit('agent/created', { agent });
  const deliver = createFollowupDelivery({ tracking });
  const r = await deliver({ id: 't1', content: '旧任务', conversationId: 'sess-1', model: { provider: 'p', model: 'm' } });
  assert.equal(r, true, 'delivered normally, model field silently ignored');
  assert.equal(agent.messages.length, 1);
});

test('busy agent (runMaintenance throws) propagates so the scheduler retries', async () => {
  const ctx = mkCtx();
  const tracking = installAgentTracking(ctx);
  const agent = mkAgent('sess-1', { runMaintenance: async () => { throw new Error('busy'); } });
  ctx.emit('agent/created', { agent });
  const deliver = createFollowupDelivery({ tracking });
  await assert.rejects(() => deliver({ id: 't1', content: 'x', conversationId: 'sess-1' }), /busy/);
});

// --- deliver without a live agent (opt-in wake hook) --------------------------
test('resolveAgent wakes a cold conversation and the message lands there', async () => {
  const ctx = mkCtx();
  const tracking = installAgentTracking(ctx);
  const woken = mkAgent('sess-cold');
  const asked = [];
  const deliver = createFollowupDelivery({
    tracking,
    resolveAgent: async (item) => { asked.push(item.conversationId); ctx.emit('agent/created', { agent: woken }); return woken; },
  });
  assert.equal(await deliver({ id: 't1', content: 'поздравляю', conversationId: 'sess-cold' }), true);
  assert.deepEqual(asked, ['sess-cold'], 'wake hook asked for exactly the task conversation');
  assert.equal(woken.messages.length, 1);
  assert.equal(woken.messages[0].content[0].text, 'поздравляю');
  assert.equal(woken.messages[0].role, 'user', 'still a normal user bubble');
});

test('resolveAgent is not consulted while the conversation has a live agent', async () => {
  const ctx = mkCtx();
  const tracking = installAgentTracking(ctx);
  const agent = mkAgent('sess-1');
  ctx.emit('agent/created', { agent });
  let asked = 0;
  const deliver = createFollowupDelivery({ tracking, resolveAgent: async () => { asked++; return agent; } });
  await deliver({ id: 't1', content: 'x', conversationId: 'sess-1' });
  assert.equal(asked, 0, 'no needless resume');
});

test('a wake that returns nothing keeps the NO_LIVE_AGENT path (poll)', async () => {
  const ctx = mkCtx();
  const tracking = installAgentTracking(ctx);
  const deliver = createFollowupDelivery({ tracking, resolveAgent: async () => null });
  await assert.rejects(
    () => deliver({ id: 't1', content: 'x', conversationId: 'sess-gone' }),
    (err) => err.code === 'NO_LIVE_AGENT',
  );
});

test('a failing wake reports WAKE_FAILED (backoff) instead of NO_LIVE_AGENT (poll)', async () => {
  const ctx = mkCtx();
  const tracking = installAgentTracking(ctx);
  const deliver = createFollowupDelivery({ tracking, resolveAgent: async () => { throw new Error('writer held'); } });
  await assert.rejects(
    () => deliver({ id: 't1', content: 'x', conversationId: 'sess-1' }),
    (err) => err.code === 'WAKE_FAILED' && /writer held/.test(err.message) && err.cause instanceof Error,
  );
});

test('a wake without host services yet keeps WAKE_UNAVAILABLE (poll, not backoff)', async () => {
  const ctx = mkCtx();
  const tracking = installAgentTracking(ctx);
  const deliver = createFollowupDelivery({
    tracking,
    resolveAgent: async () => { const err = new Error('agents service not composed'); err.code = 'WAKE_UNAVAILABLE'; throw err; },
  });
  await assert.rejects(
    () => deliver({ id: 't1', content: 'x', conversationId: 'sess-1' }),
    (err) => err.code === 'WAKE_UNAVAILABLE',
  );
});

// --- cancel racing an in-flight delivery --------------------------------------
test('isCancelled aborts before injection: the message never reaches the agent', async () => {
  const ctx = mkCtx();
  const tracking = installAgentTracking(ctx);
  const agent = mkAgent('sess-1');
  ctx.emit('agent/created', { agent });
  const deliver = createFollowupDelivery({ tracking });
  await assert.rejects(
    () => deliver({ id: 't1', content: 'x', conversationId: 'sess-1' }, { isCancelled: () => true }),
    (err) => err.code === 'CANCELLED',
  );
  assert.equal(agent.messages.length, 0, 'nothing injected');
});

test('isCancelled is re-checked after a slow wake (cancel while the session resumes)', async () => {
  const ctx = mkCtx();
  const tracking = installAgentTracking(ctx);
  const woken = mkAgent('sess-cold');
  let cancelled = false;
  const deliver = createFollowupDelivery({
    tracking,
    resolveAgent: async () => { cancelled = true; return woken; }, // cancel lands during the resume
  });
  await assert.rejects(
    () => deliver({ id: 't1', content: 'x', conversationId: 'sess-cold' }, { isCancelled: () => cancelled }),
    (err) => err.code === 'CANCELLED',
  );
  assert.equal(woken.messages.length, 0, 'woken session got no message');
});
