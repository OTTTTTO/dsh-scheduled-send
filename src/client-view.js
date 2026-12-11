// Browser view layer for dsh-scheduled-send.
// This file is CONCATENATED into lib/client.js by scripts/build-client.mjs
// together with src/client-core.js — it must stay import/export-free plain JS.
// Inside the bundle it references: React (platform module) and the client-core
// helpers (sortTasks/collapseState/formatLocalTime/formatCountdown/…).

/* ==== view ==== */
function createClientPluginBody(React) {
  const h = React.createElement;
  const TOUCH_MIN = 40; // FIX 5: touch target height on mobile

  /**
   * Locale seat for a slot component. The renderer injects `t` for entries
   * registered with `locale: NS`; it follows the active DSH UI language and
   * falls back to English. Without a seat (or when the namespace is not
   * registered) the built-in English copy applies, so a reader whose language
   * is not Chinese never sees Chinese by default.
   */
  function tOf(props) {
    const seat = props && props.t;
    return typeof seat === "function" ? seat : builtinT;
  }

  function pad2(n) { return String(n).padStart(2, "0"); }

  function toDatetimeLocalValue(ms) {
    const d = new Date(ms);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate())
      + "T" + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }

  function isMobile() {
    return isMobileViewport(typeof window !== "undefined" ? window.matchMedia : null);
  }

  /* --- ⏰ composer button (conversation.input.right) -------------------- */
  function ScheduleButton(props) {
    const core = props.core;
    const t = tOf(props);
    const [open, setOpen] = React.useState(false);
    const [timeValue, setTimeValue] = React.useState("");
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState(null);
    // standard session props: useInput(s => s.draft) reads the composer draft
    const draft = typeof props.useInput === "function"
      ? (props.useInput((s) => (s == null ? "" : s.draft)) ?? "")
      : "";
    const mobile = isMobile();

    const openPopover = () => {
      setTimeValue(toDatetimeLocalValue(typeof core.defaultSendAt === "function" ? core.defaultSendAt() : Date.now() + 5 * 60_000));
      setError(null);
      setOpen(true);
    };

    const submit = async () => {
      if (busy) return;
      const content = String(draft ?? "");
      if (!content.trim()) { setError(t("error.empty")); return; }
      const at = timeValue ? new Date(timeValue).getTime() : NaN;
      if (!Number.isFinite(at) || at <= Date.now()) { setError(t("error.past")); return; }
      setBusy(true);
      setError(null);
      try {
        const payload = { content, sendAt: at, conversationId: props.sessionId };
        await core.scheduleMessage(payload);
        // sidebar panel has its own state: refresh it NOW (its 8s poll would
        // otherwise lag ~10s behind a fresh task)
        if (props.onTaskCreated) void props.onTaskCreated();
        // spec: 内容转为定时任务并清空输入框 — 绝不立即发送（不调 submit）
        if (props.inputActions && typeof props.inputActions.setDraft === "function") props.inputActions.setDraft("");
        setOpen(false);
      } catch (err) {
        // FIX 4 failure mode: nothing was enqueued — keep the popover open
        // with the form (time + draft) intact and surface the error.
        setError(String(err?.message || err));
      } finally {
        setBusy(false);
      }
    };

    const btnStyle = {
      cursor: "pointer", flexShrink: 0, border: "1px solid " + (open ? "#3b82f6" : "transparent"),
      background: open ? "rgba(59,130,246,.12)" : "transparent",
      color: open ? "#3b82f6" : "inherit",
      borderRadius: 999, fontSize: 12, fontWeight: 600, lineHeight: "18px", padding: "1px 8px",
      display: "inline-flex", alignItems: "center", gap: 3,
      opacity: open ? 1 : 0.8,
      ...(mobile ? { minHeight: TOUCH_MIN } : {}),
    };
    const isDark = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    // FIX 5: on ≤480px the popover spans (nearly) the full viewport width.
    const popCard = {
      position: "absolute", bottom: "100%", right: 0, marginBottom: 6, zIndex: 30,
      minWidth: 280, padding: "10px 12px", fontSize: 12,
      borderRadius: 12, border: "1px solid " + (isDark ? "rgba(255,255,255,.14)" : "rgba(0,0,0,.10)"),
      background: isDark ? "#1c1c1e" : "#fff",
      boxShadow: "0 8px 24px rgba(0,0,0,.18)",
      color: isDark ? "#eee" : "#111",
      ...(mobile ? { left: 0, right: 0, minWidth: 0, width: "calc(100vw - 16px)", maxWidth: "calc(100vw - 16px)", boxSizing: "border-box" } : {}),
    };
    const fieldLbl = { display: "block", fontSize: 11, opacity: .65, margin: "6px 0 3px" };
    const fieldIn = {
      width: "100%", boxSizing: "border-box",
      border: "1px solid " + (isDark ? "rgba(255,255,255,.2)" : "rgba(0,0,0,.18)"),
      borderRadius: 8, padding: "5px 8px", fontSize: 12,
      background: isDark ? "rgba(255,255,255,.05)" : "#fff", color: "inherit",
      ...(mobile ? { minHeight: TOUCH_MIN } : {}),
    };
    const actionBtn = (extra) => ({
      cursor: "pointer", borderRadius: 999, padding: "5px 16px", fontSize: 12, ...(extra || {}),
      ...(mobile ? { minHeight: TOUCH_MIN, boxSizing: "border-box" } : {}),
    });

    return h("div", { "data-plugin": "dsh-scheduled-send-button", style: { position: "relative", display: "inline-flex", alignItems: "center", gap: 6 } }, [
      open
        ? h("span", { key: "badge", style: { flexShrink: 0 } },
            h("span", { style: {
              display: "inline-flex", alignItems: "center", borderRadius: 999,
              padding: "1px 8px", fontSize: 11, fontWeight: 700,
              background: "rgba(59,130,246,.16)", color: "#3b82f6",
            } }, t("button.badge")))
        : null,
      h("button", {
        key: "alarm", type: "button", onClick: open ? () => setOpen(false) : openPopover,
        title: t("button.title"), "aria-label": t("button.title"), style: btnStyle,
      }, t("button.label")),
      open
        ? h("div", { key: "pop", style: popCard }, [
            h("div", { key: "title", style: { fontWeight: 700, fontSize: 13 } }, t("popover.title")),
            h("label", { key: "lt", style: fieldLbl }, t("popover.timeLabel")),
            h("input", {
              key: "t", type: "datetime-local", value: timeValue,
              onChange: (e) => setTimeValue(e?.target?.value ?? e), style: fieldIn,
            }),
            h("div", { key: "act", style: { display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" } }, [
              h("button", {
                key: "ok", type: "button", disabled: busy, onClick: submit,
                style: actionBtn({ border: "none", fontWeight: 600, color: "#fff", background: "#3b82f6", opacity: busy ? .6 : 1, cursor: busy ? "wait" : "pointer" }),
              }, busy ? t("popover.submitting") : t("popover.confirm")),
              h("button", {
                key: "no", type: "button", onClick: () => setOpen(false),
                style: actionBtn({ border: "1px solid " + (isDark ? "rgba(255,255,255,.2)" : "rgba(0,0,0,.18)"), background: "transparent", color: "inherit", cursor: "pointer" }),
              }, t("common.cancel")),
              error ? h("span", { key: "e", style: { color: "#dc2626", wordBreak: "break-word" } }, error) : null,
            ]),
          ])
        : null,
    ]);
  }

  /* --- pending-task dock (conversation.input.dock) ---------------------- */
  function ScheduledDock(props) {
    const core = props.core;
    const t = tOf(props);
    const [, setTick] = React.useState(0);
    // FIX 2: tri-state user override — null = default policy, 'expanded',
    // 'collapsed' (manual collapse-all works for ANY count).
    const [user, setUser] = React.useState(null);
    const mobile = isMobile();

    // FIX 1: react to sessionId changes — bind the core to the NEW session
    // and refresh IMMEDIATELY (no waiting for the next poll tick).
    React.useEffect(() => {
      let stopped = false;
      let timer = null;
      core.setSession(props.sessionId);
      const loop = async () => {
        if (stopped) return;
        await core.refresh().catch(() => {});
        if (!stopped) setTick((n) => n + 1);
        if (!stopped) { timer = setTimeout(loop, 3000); timer.unref?.(); }
      };
      void loop();
      return () => {
        stopped = true;
        clearTimeout(timer);
      };
    }, [props.sessionId]);
    // countdown ticker
    React.useEffect(() => {
      const t = setInterval(() => setTick((n) => n + 1), 1000);
      t.unref?.(); // never hold the host loop for a UI countdown
      return () => clearInterval(t);
    }, []);

    const tasks = core.visibleTasks();
    const err = core.lastError();
    const st = collapseState(tasks, { user, mobile, t });
    const visible = tasks.slice(0, st.visibleCount);
    const showToggle = tasks.length > 0;
    if (!tasks.length && !err) return null;

    const rowStyle = {
      display: "flex", flexDirection: "column", gap: 2, width: "100%", maxWidth: "48rem",
      margin: "2px auto 0", fontSize: 12, lineHeight: "18px",
      boxSizing: "border-box",
    };
    const entryStyle = {
      display: "flex", flexDirection: "column", gap: 2, padding: "4px 8px", borderRadius: 8,
      background: "rgba(59,130,246,.10)", border: "1px solid rgba(59,130,246,.22)",
      maxWidth: "100%", width: "100%", boxSizing: "border-box", overflowWrap: "break-word",
    };
    const srcStyle = {
      margin: 0, whiteSpace: "pre-wrap", fontFamily: "monospace", fontSize: 12,
      wordBreak: "break-word", maxWidth: "100%",
    };
    const metaStyle = { display: "flex", alignItems: "center", gap: 8, color: "rgba(128,128,128,1)", flexWrap: "wrap", maxWidth: "100%" };
    const cancelBtn = (id) => h("button", {
      key: "x", type: "button", onClick: () => { core.cancelTask(id); },
      style: {
        cursor: "pointer", border: "1px solid rgba(128,128,128,.4)", borderRadius: 999, padding: "0 8px",
        fontSize: 11, background: "transparent", color: "inherit", flexShrink: 0,
        ...(mobile ? { minHeight: TOUCH_MIN } : {}),
      },
    }, t("common.cancel"));

    return h("div", { "data-plugin": "dsh-scheduled-send-dock", style: rowStyle }, [
      err
        ? h("div", {
            key: "err",
            style: { padding: "3px 8px", borderRadius: 8, background: "rgba(220,38,38,.10)", color: "#dc2626", wordBreak: "break-word" },
          }, t("dock.errorPrefix") + err)
        : null,
      showToggle && st.summary
        ? h("button", {
            key: "sum", type: "button",
            onClick: () => { setUser(st.display === "expanded" ? "collapsed" : "expanded"); setTick((n) => n + 1); },
            style: {
              cursor: "pointer", alignSelf: "center", border: "1px solid rgba(59,130,246,.35)", borderRadius: 999,
              padding: "1px 10px", fontSize: 11, fontWeight: 600, background: "rgba(59,130,246,.10)", color: "inherit",
              ...(mobile ? { minHeight: TOUCH_MIN, boxSizing: "border-box" } : {}),
            },
          }, st.summary)
        : null,
      visible.map((task) => h("div", { key: task.id, style: entryStyle }, [
          h("div", { key: "src", style: srcStyle }, task.content),
          h("div", { key: "meta", style: metaStyle }, [
            h("span", { key: "at" }, formatLocalTime(task.sendAt)),
            h("span", { key: "cd" }, t("dock.sendsIn", { countdown: formatCountdown(task.sendAt, Date.now(), t) })),
            h("span", { key: "sp", style: { marginLeft: "auto" } }, cancelBtn(task.id)),
          ]),
        ])),
    ]);
  }

  /* --- sidebar footer「定时任务」panel (0.3.0) ---------------------------- */
  function ScheduledTasksPanel(props) {
    const core = props.panelCore;
    const t = tOf(props);
    const [open, setOpen] = React.useState(false);
    const [tick, setTick] = React.useState(0);
    const [hover, setHover] = React.useState(false);
    const mobile = isMobile();

    // keep the badge alive even while the panel is closed: poll the FULL
    // (unfiltered) state — every conversation's pending tasks, 8s cadence.
    React.useEffect(() => {
      let stopped = false;
      let timer = null;
      const loop = async () => {
        if (stopped) return;
        await core.refresh().catch(() => {});
        if (!stopped) setTick((n) => n + 1);
        if (!stopped) { timer = setTimeout(loop, 8000); timer.unref?.(); }
      };
      void loop();
      return () => { stopped = true; clearTimeout(timer); };
    }, []);

    const all = core.visibleTasks(); // ALL sessions, sendAt ascending
    const err = core.lastError();
    const MAX_ROWS = 100;
    const annotated = annotateSessions(all.slice(0, MAX_ROWS), props.sessionById ? props.sessionById() : null);
    const overflow = Math.max(0, all.length - annotated.length);

    const isDark = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    // mirrors usage-stats' footer trigger: same metrics + theme variables as
    // the system sidebar rows (hover comes from the injected var-only rule)
    const layerStyle = {
      flex: "none", alignItems: "center", width: "100%",
      margin: "2px 0", display: "flex", position: "relative",
    };
    const entryBtn = {
      width: "100%", height: 32, color: "var(--dsw-alias-label-primary)",
      cursor: "pointer", background: "0 0", border: "none", borderRadius: 8,
      alignItems: "center", gap: 8, padding: "0 8px", fontFamily: "inherit",
      fontSize: 12, display: "inline-flex", overflow: "hidden",
      ...(mobile ? { minHeight: 40 } : {}),
    };
    const iconBox = { display: "inline-flex", width: 16, fontSize: 13, justifyContent: "center", flexShrink: 0 };
    const labelStyle = { textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, overflow: "hidden" };
    const amountStyle = {
      color: "var(--dsw-alias-label-secondary)", fontVariantNumeric: "tabular-nums",
      flex: "none", fontSize: 12, fontWeight: 600, lineHeight: "16px",
    };
    const countStyle = {
      color: "var(--dsw-alias-label-tertiary)", fontVariantNumeric: "tabular-nums",
      flex: "none", marginLeft: "auto", fontSize: 12, lineHeight: "16px",
    };
    const badge = (n) => h("span", {
      key: "b", "data-badge": n,
      style: {
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        minWidth: 16, height: 16, padding: "0 4px", borderRadius: 999,
        background: "#3b82f6", color: "#fff", fontSize: 10, fontWeight: 700,
      },
    }, String(n));

    const jump = (task) => {
      // failure mode: jump unavailable/unknown session → keep the panel open,
      // keep the row (still cancellable); never throw into the click handler.
      const ok = props.openSession ? props.openSession(task.conversationId) : false;
      if (ok) setOpen(false);
    };
    const cancelBtn = (task) => h("button", {
      key: "x", type: "button",
      onClick: (e) => {
        if (e && typeof e.stopPropagation === "function") e.stopPropagation();
        core.cancelTask(task.id).catch(() => {});
        setTick((n) => n + 1);
      },
      style: {
        cursor: "pointer", border: "1px solid rgba(128,128,128,.4)", borderRadius: 999,
        padding: "0 8px", fontSize: 11, background: "transparent", color: "inherit", flexShrink: 0,
        ...(mobile ? { minHeight: TOUCH_MIN, boxSizing: "border-box" } : {}),
      },
    }, t("common.cancel"));

    // panel switch: deliver even when the conversation has no live agent
    const wakeOn = core.settings().deliverWithoutLiveAgent === true;
    const wakeRow = h("label", {
      key: "wake",
      title: t("settings.wakeHint"),
      style: {
        display: "flex", alignItems: "center", gap: 6, marginBottom: 6,
        fontSize: 11, opacity: .85, cursor: "pointer", lineHeight: "16px",
        ...(mobile ? { minHeight: TOUCH_MIN, boxSizing: "border-box" } : {}),
      },
    }, [
      h("input", {
        key: "cb", type: "checkbox", checked: wakeOn,
        style: { width: 14, height: 14, margin: 0, accentColor: "#3b82f6", flexShrink: 0 },
        onChange: (e) => {
          const next = !!e?.target?.checked;
          // optimistic: the poll re-reads the host value; a rejection simply
          // leaves the host value in place on the next refresh
          core.setSettings({ deliverWithoutLiveAgent: next }).catch(() => {});
          setTick((n) => n + 1);
        },
      }),
      h("span", { key: "l" }, t("settings.wake")),
    ]);

    const footer = open
      ? h("div", {
          key: "panel", "data-plugin": "dsh-scheduled-send-sidebar-panel",
          style: {
            position: "fixed", bottom: 56, left: 12, zIndex: 50,
            width: 340, maxWidth: "calc(100vw - 24px)", maxHeight: "70vh", overflowY: "auto",
            boxSizing: "border-box", padding: "10px 12px", fontSize: 12,
            borderRadius: 12, border: "1px solid " + (isDark ? "rgba(255,255,255,.14)" : "rgba(0,0,0,.10)"),
            background: isDark ? "#1c1c1e" : "#fff",
            boxShadow: "0 8px 24px rgba(0,0,0,.18)",
            color: isDark ? "#eee" : "#111",
            ...(mobile ? { left: 8, width: "calc(100vw - 16px)", maxWidth: "calc(100vw - 16px)" } : {}),
          },
        }, [
          h("div", {
            key: "head", style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 6 },
          }, [
            h("span", { key: "t", style: { fontWeight: 700, fontSize: 13 } }, t("panel.title")),
            h("span", { key: "n", style: { opacity: .6 } }, all.length ? t("panel.pending", { n: all.length }) : ""),
            h("button", {
              key: "close", type: "button", onClick: () => setOpen(false),
              title: t("common.close"), "aria-label": t("common.close"),
              style: { cursor: "pointer", marginLeft: "auto", border: "none", background: "transparent", color: "inherit", fontSize: 14, lineHeight: 1 },
            }, "✕"),
          ]),
          wakeRow,
          err
            ? h("div", {
                key: "err",
                style: { padding: "3px 8px", borderRadius: 8, background: "rgba(220,38,38,.10)", color: "#dc2626", wordBreak: "break-word" },
              }, t("dock.errorPrefix") + err)
            : null,
          !all.length && !err
            ? h("div", { key: "empty", style: { padding: "18px 0", textAlign: "center", opacity: .6 } }, [
                h("div", { key: "l1" }, t("panel.empty")),
                h("div", { key: "l2", style: { marginTop: 4 } }, t("panel.emptyHint")),
              ])
            : null,
          annotated.map((task) => h("div", {
            key: task.id, "data-task": task.id,
            onClick: () => { if (task.sessionExists) jump(task); },
            title: task.sessionExists ? t("panel.rowOpen") : t("panel.rowDead"),
            style: {
              display: "flex", flexDirection: "column", gap: 2, padding: "6px 8px", marginBottom: 4,
              borderRadius: 8, background: "rgba(59,130,246,.10)", border: "1px solid rgba(59,130,246,.22)",
              cursor: task.sessionExists ? "pointer" : "default",
              opacity: task.sessionExists ? 1 : 0.5,
              wordBreak: "break-word", maxWidth: "100%", boxSizing: "border-box",
            },
          }, [
            h("div", { key: "c", style: { whiteSpace: "pre-wrap", fontFamily: "monospace" } },
              summarizeContent(task.content) || t("panel.emptyContent")),
            h("div", { key: "m", style: { display: "flex", alignItems: "center", gap: 8, color: "rgba(128,128,128,1)" } }, [
              h("span", { key: "s", style: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                task.sessionExists ? task.sessionTitle : t("panel.sessionMissing")),
              h("span", { key: "at" }, formatLocalTime(task.sendAt)),
            ]),
            h("div", { key: "act", style: { display: "flex", alignItems: "center", gap: 8 } }, [
              h("span", { key: "cd", style: { color: "#3b82f6", fontWeight: 600 } },
                t("panel.sendsIn", { countdown: formatCountdown(task.sendAt, Date.now(), t) })),
              h("span", { key: "sp", style: { marginLeft: "auto" } }, cancelBtn(task)),
            ]),
          ])),
          overflow > 0
            ? h("div", { key: "more", style: { textAlign: "center", opacity: .6, padding: "4px 0" } },
                t("panel.more", { shown: annotated.length, total: all.length }))
            : null,
        ])
      : null;

    return h("div", { "data-plugin": "dsh-scheduled-send-sidebar", style: layerStyle }, [
      h("style", { key: "css" }, '.ssb_badge:hover{background:var(--dsw-alias-interactive-bg-hover-solid)}'),
      h("button", {
        key: "btn", type: "button",
        className: "ssb_badge",
        onClick: () => { setOpen(!open); setTick((n) => n + 1); },
        title: t("panel.titleShort"), "aria-label": t("panel.titleShort"), style: entryBtn,
      }, [
        h("span", { key: "i", style: iconBox }, "⏰"),
        h("span", { key: "l", style: labelStyle }, t("panel.titleShort")),
        all.length ? badge(all.length) : null,
      ]),
      footer,
    ]);
  }

  /* --- bundle configuration card (Plugins page → this bundle's page) ---- */
  function ScheduledSettingsCard(props) {
    const t = tOf(props);
    const core = props.settingsCore || {
      read: () => ({}),
      refresh: async () => ({}),
      set: async () => ({}),
    };
    const [, setTick] = React.useState(0);
    const [error, setError] = React.useState(null);

    // the page mounts without a poll: read the host value once on mount
    React.useEffect(() => {
      let stopped = false;
      void (async () => {
        await core.refresh().catch(() => {});
        if (!stopped) setTick((n) => n + 1);
      })();
      return () => { stopped = true; };
    }, []);

    const on = core.read().deliverWithoutLiveAgent === true;
    return h("div", {
      "data-plugin": "dsh-scheduled-send-settings",
      style: { fontSize: 12, lineHeight: "18px", maxWidth: "42rem" },
    }, [
      h("label", {
        key: "row",
        style: { display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" },
      }, [
        h("input", {
          key: "cb", type: "checkbox", checked: on,
          style: { width: 14, height: 14, margin: "2px 0 0", accentColor: "#3b82f6", flexShrink: 0 },
          onChange: (e) => {
            const next = !!e?.target?.checked;
            setError(null);
            core.set({ deliverWithoutLiveAgent: next }).catch((err) => setError(String(err?.message || err)));
            setTick((n) => n + 1);
          },
        }),
        h("span", { key: "l", style: { flex: 1, minWidth: 0 } }, [
          h("span", { key: "t", style: { fontWeight: 600 } }, t("settings.wake")),
          h("span", { key: "h", style: { display: "block", opacity: .65, marginTop: 2 } }, t("settings.wakeHint")),
        ]),
      ]),
      error ? h("p", { key: "e", style: { color: "#dc2626", margin: "4px 0 0" } }, error) : null,
    ]);
  }

  /** Client plugin body. Returns the cordis plugin ({inject, apply}). */
  return function buildPlugin({ stateRoutePath, fetchImpl }) {
    const schedulePath = stateRoutePath.replace(/\/state$/, "/schedule");
    const configPath = stateRoutePath.replace(/\/state$/, "/config");
    const doFetch = fetchImpl || ((...a) => fetch(...a));

    let currentSessionId = null;

    const doCancel = async (id) => {
      const res = await doFetch(schedulePath + "?id=" + encodeURIComponent(id), { method: "DELETE" });
      return res.ok;
    };

    // 0.3.0 panel core: UNBOUND (session null) — fetches the FULL task list
    // (no conversationId filter) for the sidebar badge + panel; cancel reuses
    // the same DELETE route (cross-conversation).
    const panelCore = createScheduledClientState({
      fetchState: async () => {
        const res = await doFetch(stateRoutePath, { headers: { accept: "application/json" } });
    // cross-instance sync: a cancel/create in either surface refreshes the
    // other immediately (no 4s poll lag)
    core.onChanged = (id) => { if (id) panelCore.removeTask(id); void panelCore.refresh(); };
    panelCore.onChanged = () => { void core.refresh(); };
        if (!res.ok) throw new Error("state HTTP " + res.status);
        return res.json();
      },
      cancelSchedule: doCancel,
      postSettings: async (patch) => {
        const res = await doFetch(configPath, {
          method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(patch),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || ("HTTP " + res.status));
        return body.settings || {};
      },
    });
    panelCore.setSession(null);

    const core = createScheduledClientState({
      fetchState: async () => {
        // ask the host for THIS conversation's view (the core's bound session
        // is authoritative — the view binds it before every refresh); the
        // core still filters strictly client-side against stale caches.
        const sid = core.currentSession();
        const q = sid ? "?conversationId=" + encodeURIComponent(sid) : "";
        const res = await doFetch(stateRoutePath + q, { headers: { accept: "application/json" } });
        if (!res.ok) throw new Error("state HTTP " + res.status);
        return res.json();
      },
      postSchedule: async (payload) => {
        const res = await doFetch(schedulePath, {
          method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(payload),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || ("HTTP " + res.status));
        return body;
      },
      cancelSchedule: async (id) => {
        const res = await doFetch(schedulePath + "?id=" + encodeURIComponent(id), { method: "DELETE" });
        return res.ok;
      },
    });
    core.defaultSendAt = () => defaultSendAt();

    // sessions: sidebar panel jump (0.3.0); locale: the dictionaries and the
    // t() seat every surface translates through.
    const inject = ["slots", "sessions", "locale"];
    function apply(ctx) {
      // UI copy: zh + en dictionaries on the DSH locale service, plus Russian as
      // its own per-locale registration. DSH resolves a language's fallback
      // chain and ends it at en, so any language without a dictionary here reads
      // the English copy; a switch re-renders the slots live.
      try {
        if (typeof ctx.effect === "function" && ctx.locale && typeof ctx.locale.register === "function") {
          ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-scheduled-send: dictionaries");
          ctx.effect(() => ctx.locale.register(NS, "ru", ru), "dsh-scheduled-send: russian dictionary");
        }
      } catch (err) {
        // Locale service unavailable in this composition — the built-in English
        // copy (builtinT) keeps the surfaces readable.
      }
      // due-time delivery: refresh the sidebar panel the moment a task fires
      ctx.on?.('guard/scheduled-due', () => { void panelCore.refresh(); });
      ctx.on?.('guard/scheduled-dropped', () => { void panelCore.refresh(); });
      ctx.inject(inject, (scope) => {
        // 0.3.0 session navigation, sourced from the sessions service:
        //  - open(id) selects a session as current (unknown ids throw → false)
        //  - list.getSnapshot().byId maps id → {displayTitle} for row labels
        const svc = scope.sessions;
        const openSession = (sid) => {
          try {
            if (svc && typeof svc.open === "function" && sid) { svc.open(sid); return true; }
          } catch (err) { /* unknown session — degrade, row stays cancellable */ }
          return false;
        };
        const sessionById = () => {
          try { return (svc && svc.list && svc.list.getSnapshot && svc.list.getSnapshot().byId) || {}; }
          catch (err) { return {}; }
        };
        scope.slots.inject("sidebar.footer.action", () => scope.slots.register({
          name: "sidebar.footer.action",
          id: "@ottttto/dsh-scheduled-send",
          order: 20,
          locale: NS,
        }, (slotProps) => ScheduledTasksPanel({ ...(slotProps || {}), panelCore, openSession, sessionById })));
        scope.slots.inject("conversation.input.right", () => scope.slots.register({
          name: "conversation.input.right",
          id: "@ottttto/dsh-scheduled-send",
          order: 100,
          locale: NS,
          inject: (sessionId) => {
            currentSessionId = sessionId;
            core.setSession(sessionId); // dock/button are conversation-scoped
            return { sessionId, core, onTaskCreated: () => panelCore.refresh() };
          },
        }, ScheduleButton));
        scope.slots.inject("conversation.input.dock", () => scope.slots.register({
          name: "conversation.input.dock",
          id: "@ottttto/dsh-scheduled-send",
          order: 30,
          locale: NS,
          inject: (sessionId) => {
            currentSessionId = sessionId;
            core.setSession(sessionId);
            return { sessionId, core, onTaskCreated: () => panelCore.refresh() };
          },
        }, ScheduledDock));
        // The canonical settings seat in the desktop app: the bundle's own page
        // on the sidebar **Plugins** page (between its description and its rows),
        // keyed by the bundle package name. Rendered with `view: 'page'` only.
        scope.slots.inject("plugins.bundle.config", () => scope.slots.register({
          name: "plugins.bundle.config",
          key: "@ottttto/dsh-scheduled-send",
          locale: NS,
          inject: () => ({
            settingsCore: {
              read: () => panelCore.settings(),
              refresh: () => panelCore.refresh(),
              set: (patch) => panelCore.setSettings(patch),
            },
          }),
        }, ScheduledSettingsCard));
      });
    }
    return { core, inject, apply };
  };
}
