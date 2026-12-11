// Host-side HTTP routes for the browser client. The web GUI cannot subscribe
// to host cordis events directly; the browser client polls GET state and
// calls POST/DELETE for scheduling. Payloads are display-safe only (no
// secrets ever leave the host).
//
//   GET    /plugin-data/dsh-scheduled-send/state          → {now, tasks[], settings}
//   POST   /plugin-data/dsh-scheduled-send/schedule       → create {content, sendAt, conversationId}
//   DELETE /plugin-data/dsh-scheduled-send/schedule?id=…  → cancel
//   POST   /plugin-data/dsh-scheduled-send/config         → {deliverWithoutLiveAgent}
//
// The model-switch feature (popover dropdown, model-selected confirm route,
// pending-switch payload) has been REMOVED. A legacy POST body containing a
// `model` field is accepted and ignored.

export const STATE_PATH = '/plugin-data/dsh-scheduled-send/state';
export const SCHEDULE_PATH = '/plugin-data/dsh-scheduled-send/schedule';
export const CONFIG_PATH = '/plugin-data/dsh-scheduled-send/config';

/**
 * Register the routes on the host webServer.
 * @param {object} webServer ctx.webServer (dsh-host-webserver service)
 * @param {object} cache ctx.scheduledSend state: {scheduler, now}
 * @returns {() => void} disposer
 */
export function registerScheduledSendRoutes(webServer, cache) {
  const now = () => (typeof cache.now === 'function' ? cache.now() : Date.now());
  const sendJson = (res, status, payload) => {
    // dsh-host-webserver contract: the handler owns the raw node response —
    // it must writeHead/end itself; returning an object writes nothing.
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(payload));
  };
  const readBody = async (req) => {
    let text = '';
    for await (const chunk of req || []) text += chunk;
    if (!text) return {};
    try { return JSON.parse(text); } catch { return null; }
  };

  const disposers = [];

  // GET state (?conversationId= filters tasks to that conversation)
  disposers.push(webServer.register({
    kind: 'exact',
    path: STATE_PATH,
    handler: async (req = {}, res) => {
      if ((req.method || 'GET').toUpperCase() !== 'GET') {
        sendJson(res, 405, { error: 'method not allowed' });
        return;
      }
      const cid = new URL(req.url ?? '/', 'http://x').searchParams.get('conversationId');
      const own = (it) => !cid || it?.conversationId === cid;
      sendJson(res, 200, {
        now: now(),
        tasks: (cache.scheduler?.list?.() ?? []).filter(own),
        settings: typeof cache.settings?.get === 'function' ? cache.settings.get() : {},
      });
    },
  }));

  // POST/DELETE schedule
  disposers.push(webServer.register({
    kind: 'exact',
    path: SCHEDULE_PATH,
    handler: async (req = {}, res) => {
      const method = (req.method || 'GET').toUpperCase();
      if (method !== 'POST' && method !== 'DELETE') {
        sendJson(res, 405, { error: 'method not allowed' });
        return;
      }
      if (method === 'DELETE') {
        const id = new URL(req.url ?? '/', 'http://x').searchParams.get('id');
        if (!id) { sendJson(res, 400, { error: '缺少 id 参数' }); return; }
        const ok = await cache.scheduler?.cancel?.(id);
        sendJson(res, ok ? 200 : 404, ok ? { cancelled: id } : { error: '任务不存在或已发送' });
        return;
      }
      const body = await readBody(req);
      if (body === null || typeof body !== 'object') { sendJson(res, 400, { error: '请求体必须是 JSON 对象' }); return; }
      const content = typeof body.content === 'string' ? body.content : '';
      const sendAt = body.sendAt;
      const conversationId = typeof body.conversationId === 'string' ? body.conversationId : '';
      if (!content.trim()) { sendJson(res, 400, { error: '定时内容不能为空' }); return; }
      if (typeof sendAt !== 'number' || !Number.isFinite(sendAt) || sendAt <= now()) {
        sendJson(res, 400, { error: 'sendAt 必须是未来的时间戳（epoch ms）' });
        return;
      }
      if (!conversationId) { sendJson(res, 400, { error: '缺少 conversationId（会话绑定）' }); return; }
      // body.model intentionally ignored (model switching removed)
      try {
        const task = await cache.scheduler.schedule({ content, sendAt, conversationId });
        sendJson(res, 200, { task });
      } catch (err) {
        sendJson(res, 400, { error: String(err?.message || err) });
      }
    },
  }));

  // POST config — the panel switch ("deliver without a live agent").
  disposers.push(webServer.register({
    kind: 'exact',
    path: CONFIG_PATH,
    handler: async (req = {}, res) => {
      if ((req.method || 'GET').toUpperCase() !== 'POST') {
        sendJson(res, 405, { error: 'method not allowed' });
        return;
      }
      if (typeof cache.setSettings !== 'function') {
        sendJson(res, 501, { error: '设置不可用' });
        return;
      }
      const body = await readBody(req);
      if (body === null || typeof body !== 'object') {
        sendJson(res, 400, { error: '请求体必须是 JSON 对象' });
        return;
      }
      if (!('deliverWithoutLiveAgent' in body)) {
        sendJson(res, 400, { error: '缺少 deliverWithoutLiveAgent' });
        return;
      }
      if (typeof body.deliverWithoutLiveAgent !== 'boolean') {
        sendJson(res, 400, { error: 'deliverWithoutLiveAgent 必须是布尔值' });
        return;
      }
      try {
        const settings = await cache.setSettings({ deliverWithoutLiveAgent: body.deliverWithoutLiveAgent });
        sendJson(res, 200, { settings });
      } catch (err) {
        sendJson(res, 500, { error: String(err?.message || err) });
      }
    },
  }));

  return () => { for (const d of disposers) d(); };
}
