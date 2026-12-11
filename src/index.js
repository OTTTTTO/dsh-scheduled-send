// dsh-scheduled-send — host-side cordis plugin entry.
// Assembles the scheduled-send service: persistent task queue (scheduler),
// due-time delivery into the ORIGINAL conversation as a normal user bubble
// (delivery), and the host HTTP routes the browser client talks to
// (host-routes). Model switching has been REMOVED: legacy tasks carrying a
// `model` field deliver normally with the field ignored.
//
// Delivery normally needs a LIVE agent for the target conversation. The
// `deliverWithoutLiveAgent` setting (config row, or the panel switch persisted
// in <dataDir>/config.json) lets the plugin resume that conversation first, so
// a scheduled message still lands when nobody has the session open.

import { homedir } from 'node:os';
import { createScheduler } from './scheduler.js';
import { installAgentTracking, createFollowupDelivery } from './delivery.js';
import { registerScheduledSendRoutes } from './host-routes.js';
import { createSettingsStore, SETTINGS_DEFAULTS } from './settings.js';
import { fs } from './deps.js';

/**
 * Cordis plugin metadata: the loader reads the named `inject` export to wire
 * required host services into ctx before apply() runs. Without it, reading
 * `ctx.webServer` throws "cannot get property without inject" at boot.
 */
export const inject = ['webServer'];
export const name = 'dsh-scheduled-send';

/**
 * Home directory of the host process. `HOME` is unset on Windows (only
 * `USERPROFILE` exists), and interpolating it directly used to create a
 * literal `undefined/` directory next to the process working directory.
 * @returns {string}
 */
export function resolveHome(env = process.env) {
  return env.HOME || env.USERPROFILE || homedir();
}

/**
 * Persistence directory for the queue and settings.
 * @param {{dataDir?: string}} [config]
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function resolveDataDir(config = {}, env = process.env) {
  return config.dataDir || `${resolveHome(env)}/.dsh/dsh-scheduled-send`;
}

/**
 * Adopt a queue that an older build wrote into `undefined/.dsh/...` because
 * `HOME` was unset. Runs once: it only copies when the new location has no
 * queue yet, and never deletes the old file.
 * @param {string} dataDir
 * @param {string} [cwd]
 */
export async function adoptLegacyQueue(dataDir, cwd = process.cwd()) {
  const target = `${dataDir}/tasks.json`;
  try {
    await fs.access(target);
    return false; // already migrated (or this build wrote it)
  } catch {
    /* no queue at the new location yet */
  }
  const legacy = `${cwd}/undefined/.dsh/dsh-scheduled-send/tasks.json`;
  try {
    const raw = await fs.readFile(legacy, 'utf8');
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(target, raw, 'utf8');
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve an agent for a conversation, resuming the session when it has none.
 * Wired lazily through ctx.inject so a composition without `agents` or
 * `sessionPersistence` still loads the plugin (the wake path simply reports
 * itself unavailable and the scheduler keeps polling).
 * @param {object} ctx host plugin context
 * @param {object} deps test hooks
 * @returns {null | ((item:{conversationId:string}) => Promise<object>)}
 */
function installWake(ctx, deps) {
  if (typeof deps.wakeAgent === 'function') return deps.wakeAgent;
  if (typeof ctx.inject !== 'function') return null;
  let resume = null;
  try {
    ctx.inject(['agents', 'sessionPersistence'], (scope) => {
      const agents = scope.agents;
      resume = async (sessionId) => {
        const existing = typeof agents.get === 'function' ? agents.get(sessionId) : undefined;
        if (existing) return existing;
        const handle = await agents.resume({ resumeSessionId: sessionId });
        return handle.agent;
      };
    });
  } catch {
    return null;
  }
  return async (item) => {
    if (!resume) {
      const err = new Error('宿主未提供 agents 服务，无法唤醒会话');
      err.code = 'WAKE_UNAVAILABLE';
      throw err;
    }
    return resume(item.conversationId);
  };
}

/**
 * @param {object} ctx host plugin context
 * @param {object} [config] {dataDir, deliverWithoutLiveAgent} overrides
 * @param {object} [deps] test hooks: trackAgents(ctx), createUserMessage(spec),
 *        deliverDue(item), wakeAgent(item), clock, timers.
 */
export async function apply(ctx, config = {}, deps = {}) {
  const dataDir = resolveDataDir(config);
  const clock = deps.clock || config.clock || { now: () => Date.now() };
  const timers = deps.timers || config.timers || undefined;

  if (!deps.skipLegacyAdoption) await adoptLegacyQueue(dataDir).catch(() => false);

  const settings = deps.settings || createSettingsStore({
    dataDir,
    defaults: {
      ...SETTINGS_DEFAULTS,
      ...(typeof config.deliverWithoutLiveAgent === 'boolean'
        ? { deliverWithoutLiveAgent: config.deliverWithoutLiveAgent }
        : {}),
    },
  });
  if (typeof settings.load === 'function' && !deps.settings) await settings.load();

  // agent tracking: agent.id IS the conversation id, so tasks bind back to
  // their original conversation even across restarts (会话绑定+补发).
  const tracking = deps.trackAgents ? deps.trackAgents(ctx) : installAgentTracking(ctx);

  const cache = {
    dataDir,
    now: () => clock.now(),
    settings,
    setSettings: (patch) => settings.save(patch),
  };

  const wake = installWake(ctx, deps);

  const deliverDue = deps.deliverDue ?? createFollowupDelivery({
    tracking,
    createUserMessage: deps.createUserMessage,
    resolveAgent: async (item) => {
      if (settings.get().deliverWithoutLiveAgent !== true) return null;
      if (!wake || !item.conversationId) return null;
      return wake(item);
    },
  });

  cache.scheduler = await createScheduler({
    dataDir,
    clock,
    timers,
    deliver: deliverDue,
    noAgentRetryMs: deps.noAgentRetryMs || config.noAgentRetryMs,
  });
  cache.agentTracking = tracking;

  // Cleanup is registered before anything that can fail, so a half-applied
  // plugin never leaves an armed scheduler behind.
  ctx.on?.('dispose', () => {
    cache.scheduler?.dispose?.();
    tracking.dispose?.();
    cache.disposeRoutes?.();
  });

  // cordis Context is a proxy: arbitrary properties must be registered as
  // services via ctx.provide() — a bare `ctx.scheduledSend = cache` throws
  // "cannot set property without provide" at plugin load time.
  if (typeof ctx.provide === 'function') ctx.provide('scheduledSend', cache);
  else ctx.scheduledSend = cache; // test/plain-object contexts

  if (ctx.webServer?.register) {
    try {
      cache.disposeRoutes = registerScheduledSendRoutes(ctx.webServer, cache);
    } catch (err) {
      // Another instance of this plugin still owns the paths (a hot reload that
      // could not take over from the running copy reports "duplicate exact
      // route"). Refuse to run a second scheduler for the same conversations:
      // stop it and fail the activation instead of delivering behind the live
      // instance's back.
      cache.scheduler?.dispose?.();
      tracking.dispose?.();
      ctx.logger?.warn?.(`[dsh-scheduled-send] 路由注册失败，本实例不启用：${String(err?.message || err)}`);
      throw err;
    }
  } else {
    ctx.logger?.warn?.('[dsh-scheduled-send] webServer 不可用，客户端路由未注册');
  }

  // cordis treats apply()'s return value as an effect disposer: a plain
  // object here throws "TypeError: Invalid effect" at boot. Cleanup is
  // registered via ctx.on('dispose'); the state is exposed as the
  // 'scheduledSend' service above. Return nothing.
}
