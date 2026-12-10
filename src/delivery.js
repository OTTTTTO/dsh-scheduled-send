// Real injection channel for scheduled tasks. When a task comes due, we
// build a REAL user message (role 'user', fresh id, source kind 'user' with a
// `via` tag — NOT kind 'plugin', which the UI renders as an injected line
// instead of a normal user bubble) and hand it to the live agent of the task's
// ORIGINAL conversation via agent.runMaintenance(() => agent.followup(msg)).
// This mirrors the host's real prompt path
// (@deepseek-ai/dsh-api-session-controller prompt(): createUserMessage with
// kind:"user" source + followup). If the session is not live or the agent is
// busy, delivery throws so the scheduler keeps the task queued and retries.
//
// Model switching has been REMOVED. Legacy tasks may still carry a `model`
// field (written by earlier versions); it is silently ignored — the task
// delivers on the conversation's current model.

export const PLUGIN_NAME = 'dsh-scheduled-send';

/**
 * Inline equivalent of @deepseek-ai/dsh-llm createUserMessage: completes the
 * message with role 'user' and a fresh stable UUID id, then freezes it before
 * publication (same contract as the host's createUserMessage, which is not
 * resolvable from a plugin directory).
 */
export function defaultCreateUserMessage(spec) {
  const message = {
    id: crypto.randomUUID(),
    role: 'user',
    content: spec.content,
    source: spec.source,
  };
  return Object.freeze(message);
}

/**
 * Track root agents published after plugin load (same install rule as
 * dsh-schedule: agents live at load time are not adopted). agent.id IS the
 * conversation/session id (dsh-agent: agent id must equal session id), so
 * tasks bind back to their original conversation after restarts.
 * @param {object} ctx host plugin context exposing ctx.on
 * @returns {{agents:()=>any[], live:()=>any[], dispose:()=>void}}
 */
export function installAgentTracking(ctx) {
  const agents = new Set();
  let stopped = false;
  const offCreated = ctx?.on?.('agent/created', ({ agent }) => {
    if (stopped || !agent || typeof agent.followup !== 'function') return;
    agents.add(agent);
  });
  const offDisposed = ctx?.on?.('agent/disposed', ({ agent }) => {
    agents.delete(agent);
  });
  return {
    agents: () => [...agents],
    live: () => [...agents].filter((a) => typeof a.followup === 'function'),
    dispose: () => {
      stopped = true; // stop accepting new ones
      if (typeof offCreated === 'function') offCreated();
      if (typeof offDisposed === 'function') offDisposed();
    },
  };
}

/**
 * The target conversation has no live agent. Kept as a distinct code because
 * the scheduler polls (instead of backing off) and preserves the due time.
 * @returns {Error}
 */
export function noLiveAgentError() {
  const err = new Error('当前无活跃会话代理，任务保留在队列等待会话恢复后补发');
  err.code = 'NO_LIVE_AGENT';
  return err;
}

/**
 * Build the delivery callback for the scheduler: inject one due task into the
 * live session of its conversation as a follow-up user message.
 *
 * `resolveAgent(item)` is the optional wake hook: when the conversation has no
 * live agent it may resolve (or resume) one, so the setting
 * "deliver without a live agent" can hand the message to a cold session. Its
 * rejection is reported as WAKE_FAILED, which the scheduler retries with
 * backoff rather than the no-agent poll.
 * @param {object} p
 * @param {{live:()=>any[]}} p.tracking agent tracking from installAgentTracking
 * @param {(spec:object)=>object} [p.createUserMessage] message factory (injectable)
 * @param {string} [p.pluginName]
 * @param {(item:object)=>Promise<any>} [p.resolveAgent] wake hook for cold sessions
 * @returns {(item:{id:string, content:string, conversationId?:string, model?:object}) => Promise<true>}
 */
export function createFollowupDelivery({
  tracking,
  createUserMessage = defaultCreateUserMessage,
  pluginName = PLUGIN_NAME,
  resolveAgent = null,
} = {}) {
  return async function deliver(item, hooks = {}) {
    const isCancelled = typeof hooks?.isCancelled === 'function' ? hooks.isCancelled : null;
    // A cancel can land while this attempt waits (waking a session and waiting
    // for it to idle both take time), so it is re-checked at every point where
    // the message would still be droppable.
    const abortIfCancelled = () => {
      if (isCancelled && isCancelled()) {
        const err = new Error('任务已取消');
        err.code = 'CANCELLED';
        throw err;
      }
    };

    abortIfCancelled();
    const live = tracking.live();
    // bind to the task's conversation (agent.id === conversationId): a task
    // bound to a conversation NEVER falls through to another live session
    // (会话绑定); only legacy tasks without a conversationId may use any agent.
    let agent = item.conversationId
      ? live.find((a) => a.id === item.conversationId) ?? null
      : live[0] ?? null;
    if (!agent && typeof resolveAgent === 'function') {
      try {
        agent = (await resolveAgent(item)) ?? null;
      } catch (err) {
        // WAKE_UNAVAILABLE means the host services are not wired yet (a boot
        // race): the scheduler polls for it like a missing agent. Any other
        // wake failure backs off.
        if (err && err.code === 'WAKE_UNAVAILABLE') throw err;
        if (err && err.code === 'CANCELLED') throw err;
        const wrapped = new Error(`无法唤醒会话代理：${String(err?.message || err)}`);
        wrapped.code = 'WAKE_FAILED';
        wrapped.cause = err;
        throw wrapped;
      }
      abortIfCancelled();
    }
    if (!agent) throw noLiveAgentError();
    const message = createUserMessage({
      content: [{ type: 'text', text: item.content }],
      source: { kind: 'user', via: pluginName },
    });
    // runMaintenance throws when the agent is mid-turn (busy) — the throw
    // propagates so the scheduler re-queues with backoff.
    await agent.runMaintenance(async () => {
      abortIfCancelled();
      agent.followup(message);
      return true;
    });
    return true;
  };
}
