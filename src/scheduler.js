// Scheduled sending (定时发送): persistent task queue in <dataDir>/tasks.json.
// Each task carries {content, sendAt, conversationId, model?} and fires via
// the deliver callback at sendAt. The queue survives restarts (restored +
// re-armed; overdue tasks are re-delivered to their ORIGINAL conversation),
// NO_LIVE_AGENT failures keep the ORIGINAL due time (so the task is resent as
// soon as the session reappears) but poll on a bounded interval instead of
// spinning at zero delay, other failures retry with bounded backoff. Clock and
// timers are injectable for tests.

import { fs } from './deps.js';

/** Poll interval while the target conversation has no live agent. */
export const NO_AGENT_RETRY_MS = 5_000;

function queuePath(dataDir) {
  return `${dataDir}/tasks.json`;
}

/**
 * Create the scheduler.
 * @param {object} opts
 * @param {string} opts.dataDir persistence directory
 * @param {{now:()=>number}} [opts.clock] injectable clock (default Date)
 * @param {{setTimeoutAt:(fn,atMs)=>id, clearTimeout:(id)=>void}} [opts.timers]
 *        injectable timer queue; defaults to global setTimeout/clearTimeout
 * @param {(item:object)=>Promise<void>} opts.deliver deliver one due task
 * @param {number} [opts.noAgentRetryMs] poll interval while no agent is live
 */
export async function createScheduler({ dataDir, clock = { now: () => Date.now() }, timers = defaultTimers(), deliver, noAgentRetryMs = NO_AGENT_RETRY_MS } = {}) {
  if (typeof deliver !== 'function') throw new Error('createScheduler: deliver callback required');
  await fs.mkdir(dataDir, { recursive: true });
  const path = queuePath(dataDir);

  // restore persisted queue (best-effort). Retry state is per-process: a task
  // restored after a restart starts with a clean backoff instead of inheriting
  // the attempt count (and the 5-minute ceiling) of the previous process.
  let queue = [];
  try {
    const parsed = JSON.parse(await fs.readFile(path, 'utf8'));
    if (Array.isArray(parsed.items)) {
      queue = parsed.items
        .filter((it) => it && it.id && typeof it.sendAt === 'number')
        .map((it) => ({ ...it, attempts: 0, retryAt: 0 }));
    }
  } catch {
    /* missing/corrupt → start empty */
  }

  let seq = queue.reduce((m, it) => Math.max(m, Number(String(it.id).split('-')[1]) || 0), 0);
  let armed = null; // { timerId }
  // A delivery already claimed its item (removed from `queue`), so a cancel at
  // that moment cannot delete it — it must mark the item instead. `inFlight`
  // lets cancel() answer "cancelled" and `cancelled` makes the delivery drop
  // the message before it is injected.
  const inFlight = new Set();
  const cancelled = new Set();

  const persist = async () => {
    await fs.writeFile(path, JSON.stringify({ items: queue }, null, 2) + '\n', 'utf8');
  };

  /**
   * When an item is next eligible: its original due time, pushed to `retryAt`
   * only while a NO_LIVE_AGENT poll is pending. `sendAt` itself is never
   * rewritten for that case, so the task keeps reading as overdue (and is
   * delivered the moment the conversation has an agent again).
   */
  const effectiveAt = (it) => (it.retryAt && it.retryAt > it.sendAt ? it.retryAt : it.sendAt);
  const nextDue = () => queue.reduce((m, it) => (m === null || effectiveAt(it) < m ? effectiveAt(it) : m), null);

  const fireDue = async () => {
    const now = clock.now();
    // fire in sendAt order (ascending)
    const due = queue.filter((it) => effectiveAt(it) <= now).sort((a, b) => a.sendAt - b.sendAt);
    for (const item of due) {
      queue = queue.filter((it) => it.id !== item.id); // remove first; re-queue on failure
      inFlight.add(item.id);
      const isCancelled = () => cancelled.has(item.id);
      try {
        await deliver(item, { isCancelled });
        if (isCancelled()) {
          // cancelled while the delivery was settling: the message must not be
          // retried, and the caller sees the task gone
          cancelled.delete(item.id);
        }
      } catch (err) {
        if (err && err.code === 'CANCELLED' || isCancelled()) {
          // the user cancelled while this attempt was in progress — drop it
          // for good instead of re-queueing
          cancelled.delete(item.id);
          inFlight.delete(item.id);
          continue;
        }
        item.attempts = (item.attempts || 0) + 1;
        item.lastError = String(err && err.message);
        if (err && (err.code === 'NO_LIVE_AGENT' || err.code === 'WAKE_UNAVAILABLE')) {
          // No live agent (or the wake capability is still wiring up): keep the
          // ORIGINAL due time so the task is resent as soon as the session
          // appears, but poll on an interval — re-arming at zero delay would
          // spin this loop (and the persist below) thousands of times a minute.
          item.retryAt = now + noAgentRetryMs;
        } else {
          // keep for retry: re-add with backoff pushed due time
          item.sendAt = Math.max(clock.now(), now) + Math.min(60_000 * 2 ** (item.attempts - 1), 300_000);
          item.retryAt = 0;
        }
        queue.push(item);
      } finally {
        inFlight.delete(item.id);
      }
    }
    if (due.length) await persist().catch(() => {});
    arm();
  };

  const arm = () => {
    if (armed) {
      timers.clearTimeout(armed.timerId);
      armed = null;
    }
    const due = nextDue();
    if (due === null) return;
    const delay = Math.max(0, due - clock.now());
    const timerId = timers.setTimeoutAt(() => {
      armed = null;
      return fireDue(); // return the promise so injectable timer queues can await
    }, clock.now() + delay);
    armed = { timerId };
  };

  arm();
  await persist().catch(() => {}); // ensure the file exists after first create

  return {
    /** Schedule a task. sendAt (epoch ms) is required; default is computed by the caller. */
    async schedule({ content, sendAt, conversationId, model, meta }) {
      if (typeof content !== 'string' || !content.trim()) throw new Error('定时内容不能为空');
      if (typeof sendAt !== 'number' || !Number.isFinite(sendAt)) throw new Error('sendAt 必须是时间戳（epoch ms）');
      const item = {
        id: `task-${++seq}-${sendAt}`,
        content,
        sendAt,
        conversationId: conversationId || null,
        model: model || null,
        meta: meta || null,
        createdAt: clock.now(),
        attempts: 0,
      };
      queue.push(item);
      await persist();
      arm();
      return item;
    },
    /**
     * Cancel a pending task before it fires — or one whose delivery is already
     * in progress. Returns true when the task was queued or is being delivered
     * (the delivery then drops the message before injecting it).
     */
    async cancel(id) {
      const before = queue.length;
      queue = queue.filter((it) => it.id !== id);
      if (queue.length !== before) {
        await persist();
        arm();
        return true;
      }
      if (inFlight.has(id)) {
        // claimed but not injected yet: flag it so the delivery aborts
        cancelled.add(id);
        return true;
      }
      return false;
    },
    /** Pending tasks sorted by sendAt ascending (display order). */
    list() {
      return [...queue].sort((a, b) => a.sendAt - b.sendAt).map((it) => ({ ...it }));
    },
    /** Manual tick (for tests / external loops). */
    tick: fireDue,
    async dispose() {
      if (armed) timers.clearTimeout(armed.timerId);
      armed = null;
    },
  };
}

function defaultTimers() {
  return {
    // setTimeoutAt receives an ABSOLUTE epoch-ms target (same contract as the
    // injectable test timers); convert to a relative delay for real setTimeout.
    setTimeoutAt: (fn, atMs) => {
      const t = setTimeout(fn, Math.max(0, atMs - Date.now()));
      t.unref?.();
      return t;
    },
    clearTimeout: (t) => clearTimeout(t),
  };
}
