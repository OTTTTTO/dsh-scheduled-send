# dsh-scheduled-send · 定时发送

> **EN**: Scheduled send for DeepSeek Harness (DSH) Web — draft a message in the composer, tap ⏰, and it fires into the bound conversation as a **normal user bubble** at the set time. Runs host-side: close the browser, it still sends. The UI follows your DSH language: Chinese, English and Russian are built in, every other language reads English. 中文说明如下。

<div align="center">

[![npm version](https://img.shields.io/npm/v/@ottttto/dsh-scheduled-send)](https://www.npmjs.com/package/@ottttto/dsh-scheduled-send)
[![npm downloads](https://img.shields.io/npm/dm/@ottttto/dsh-scheduled-send)](https://www.npmjs.com/package/@ottttto/dsh-scheduled-send)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/OTTTTTO/dsh-scheduled-send)](https://github.com/OTTTTTO/dsh-scheduled-send/stargazers)
[![tests](https://img.shields.io/badge/tests-88%2F88%20green-brightgreen)](#%EF%B8%8F-开发)

<br />

<img alt="功能" src="https://img.shields.io/badge/-⏰_定时发送-4d6bfe" />
<img alt="功能" src="https://img.shields.io/badge/-服务端调度_关浏览器可用-4d6bfe" />
<img alt="功能" src="https://img.shields.io/badge/-会话隔离-4d6bfe" />
<img alt="功能" src="https://img.shields.io/badge/-断电补发-4d6bfe" />
<img alt="功能" src="https://img.shields.io/badge/-侧边栏任务面板-4d6bfe" />

</div>

在 DSH Web 输入框打好草稿，点 ⏰ 选个时间——到点后消息以**正常用户气泡**出现在原会话中并自动触发模型响应。**定好就可以关掉浏览器睡觉，调度在服务端照常执行。**

## 📑 目录

- [✨ 功能一览](#-功能一览)
- [🌐 语言 / Language](#-语言--language)
- [🛎 无活跃会话时投递](#-无活跃会话时投递--deliver-without-a-live-agent)
- [🚀 安装](#-安装)（含更新 / 源码安装 / 常见问题）
- [🖼️ 使用演示](#%EF%B8%8F-使用演示)
- [🧠 工作原理](#-工作原理)
- [🔒 隐私](#-隐私)
- [⚠️ 已知限制](#%EF%B8%8F-已知限制)
- [🛠️ 开发](#%EF%B8%8F-开发)
- [⭐ Star History](#-star-history)

## 🌐 语言 / Language

插件界面文案跟随 DSH 的界面语言（Settings → General → Language）：

- 内置 **中文（zh）**、**英文（en）**、**俄文（ru）** 三套文案，经 DSH 语言服务注册（`ctx.locale.register(NS, { zh, en })` + 逐语言的 `register(NS, 'ru', ru)`），切换语言即时生效，无需刷新；
- **其余语言一律显示英文**：DSH 的词典回退链终点是 `en`，日语 / 法语 / 西语 / 德语 / 葡语等没有本插件词典的语言都回落到英文；没有语言服务时（例如在测试环境里直接渲染 bundle）同样使用内置英文；
- 中文与其他语言互不兜底——中文界面不会被英文覆盖，非中文界面也不会看到中文；
- 只有文案被翻译——到点投递的消息正文是你自己写的内容，原样发送，不会被改写。

The plugin UI follows the DSH language setting. Chinese, English and Russian dictionaries are registered with the DSH locale service (`ctx.locale.register(NS, { zh, en })` for the baseline pair, then a per-locale `ctx.locale.register(NS, 'ru', ru)`), and every slot entry declares `locale: NS`, so the renderer hands each surface the framework `t()` seat. DSH ends a language's fallback chain at `en`, so **any language without its own dictionary reads English** — never Chinese. Switching the DSH language re-renders the composer button, the in-conversation dock and the sidebar panel live. Without a locale seat (tests, exotic compositions) the built-in English copy applies. Message bodies you schedule are sent verbatim and never translated.

## ✨ 功能一览

- **⏰ 输入框定时按钮**：挂在输入框工具行（与发送按钮同行）——正常打字 → 点「⏰ 定时」→ 时间确认浮层（`datetime-local`，默认当前 +5 分钟，可改任意未来时刻）→ 确认后内容转为定时任务、输入框清空、**不立即发送**；支持多行 / Markdown 源码原样保存
- **✉️ 以你的身份发送**：到点投递走与真实发送一致的路径（`role: 'user'` 气泡 + `followup`），渲染为正常用户消息并触发模型响应
- **🖥️ 服务端调度，关浏览器不影响**：定时调度与消息注入都在 dsh 宿主进程执行，浏览器只是展示层——这是与浏览器侧定时插件的**本质区别**
- **🔒 会话隔离**：任务绑定创建时的会话（`conversationId`）；切换会话只看到该会话的任务，互不串扰
- **🗂️ 侧边栏「定时任务」面板**（v0.3.0+）：侧边栏底部入口（含全库未发送任务数气泡角标）→ 独立面板列出**所有会话**的未发送任务（sendAt 升序、内容摘要等宽展示、计划时间、倒计时、会话名）；**点击条目跳转到对应会话**；支持跨会话取消；会话已删除的条目置灰标注仍可取消
- **📋 会话内折叠列表**：输入框上方显示本会话任务；多条时常显最先到期 1 条 + 「其余 N 条 ⌄」可展开/收起；任意条数均可手动折叠
- **♻️ 断电补发**：任务持久化在本地（`~/.dsh/dsh-scheduled-send/tasks.json`），重启 DSH 后恢复队列并向原会话补发；会话不在线时保留任务，恢复即补发
- **📱 移动端适配**：≤480px 近全宽弹窗、≥40px 触控高度、面板默认收起、防横向溢出
- **🛎 无活跃会话也能投递**（v0.5.0+）：到点时若原会话没有活跃 agent，插件可先唤醒该会话再投递，无需你手动打开（见下节）

## 🚀 安装

**前置**：已装好 DSH（`dsh web` 可正常运行）。

```bash
dsh plugin --profile web add @ottttto/dsh-scheduled-send
```

装完**重启 `dsh web`** 并硬刷新浏览器（Cmd/Ctrl+Shift+R）——输入框工具排出现「⏰ 定时」按钮，侧边栏底部出现「⏰ 定时任务」入口。

<details>
<summary><b>更新 / 指定版本</b></summary>

```bash
dsh plugin --profile web update @ottttto/dsh-scheduled-send        # 升到最新
dsh plugin --profile web add @ottttto/dsh-scheduled-send@0.3.9     # 锁定版本
```

</details>

<details>
<summary><b>从源码安装（开发调试）</b></summary>

```bash
git clone https://github.com/OTTTTTO/dsh-scheduled-send.git
dsh plugin --profile web add /path/to/dsh-scheduled-send            # 本地路径安装
cd /path/to/dsh-scheduled-send && node scripts/build-client.mjs     # 改过 src/client-* 后重建 bundle
```

</details>

<details>
<summary><b>常见问题</b></summary>

| 现象 | 原因与解决 |
|---|---|
| 启动报 `Cannot find package 'dsh-scheduled-send'` | 旧版（≤0.2.1）挂载条目用了裸名。先 `dsh plugin --profile web remove dsh-scheduled-send`，再重装 scoped 包 |
| 到点没发送 | 确认 dsh 宿主进程在运行（浏览器可关，进程不能停）；查启动日志中 `[dsh-scheduled-send]` 告警 |
| 到点后消息没显示成气泡 | 升级到 ≥0.2.3（旧版 `source.kind:'plugin'` 会渲染为注入行） |
| 插件 UI 不出现 | 硬刷新浏览器（Cmd/Ctrl+Shift+R）加载新 bundle |

</details>

## 🖼️ 使用演示

<div align="center">

**① 输入内容，点「⏰ 定时」设置时间**

<img width="420" alt="创建定时任务" src="assets/screenshot-1.png" />

**② 会话内已排程 / 侧边栏全库任务面板**

<img width="420" alt="任务面板" src="assets/screenshot-2.png" />

**③ 到点后以正常用户气泡出现在会话中**

<img width="420" alt="到点气泡" src="assets/screenshot-3.png" />

</div>

## 🛎 无活跃会话时投递 / Deliver without a live agent

到点投递默认要求目标会话**有一个活跃 agent**。会话空闲后 agent 会被宿主卸载，任务就留在队列里等到会话重新活起来——这正是很多「到点了怎么没发」的原因。

v0.5.0 起插件提供一个开关：**侧边栏「定时任务」面板 → 「无活跃会话时也投递」**（默认关闭）。从 v0.5.2 起同一个开关也出现在 **侧边栏 Plugins 页面 → 本插件卡片 → 描述下方的配置区**（`plugins.bundle.config`，即桌面应用里「插件设置」的正规位置）。打开后，到点若没有活跃 agent，插件会先通过宿主 `ctx.agents` 唤醒（resume）该会话，再以正常用户气泡投递。

- 开关状态持久化在 `<dataDir>/config.json`，也可以用插件行的 `config: { deliverWithoutLiveAgent: true }` 设默认值；
- **两个入口**：侧边栏「定时任务」面板里，以及侧边栏 **Plugins** 页面 → 本插件卡片 → 描述下方的同名开关（`plugins.bundle.config` 槽位，桌面应用里插件的正式设置位置）；
- 界面文案跟随 DSH 语言（zh / en / ru）；
- 唤醒会**启动一次模型回合**并消耗 token，所以默认关闭，由你决定；
- 唤醒失败（会话已删、写入句柄被占）按退避重试（1→2→4→5 分钟上限），不会死循环；
- 关闭时行为与旧版一致：任务保留、按 5 秒间隔轮询，等你打开会话后立即补发。
- **取消是可信的**：如果取消正好落在投递过程中（例如正在唤醒会话或等待会话空闲），任务会被标记为已取消，消息在真正插入前被丢弃，`DELETE` 此时返回 200 而不是 404；
- **不会出现"幽灵实例"**：如果热重载时新实例拿不到 HTTP 路由（旧实例还占着同一个路径），新实例会立即停掉自己的调度器并让激活失败，而不是在旧实例背后偷偷再投递一次。

Delivery by default needs a **live agent** for the target conversation, and an idle session's agent is unloaded by the host — which is why a scheduled message can sit in the queue. The switch above (sidebar *Scheduled sends* panel, off by default) makes the plugin resume the conversation through the host `ctx.agents` service first and deliver into it. It starts a model turn, so it stays opt-in. The state is persisted in `<dataDir>/config.json` and can also be defaulted from the bundle row's `config`.

Two related guarantees: **cancel is honoured even mid-delivery** (the task is flagged and the message is dropped before injection, and `DELETE` answers 200 instead of 404), and a hot reload that cannot take over the plugin's HTTP routes stops its own scheduler and fails activation instead of delivering behind the running instance's back.

## 🧠 工作原理

- **宿主半**（`src/index.js`）：调度器持久化任务队列；到点经 `runMaintenance + followup` 把消息（`source.kind: "user"`，与官方发送路径一致）注入目标会话的 agent——这正是消息能以**正常用户气泡**渲染、且**无需浏览器在线**的原因
- **客户端半**（`lib/client.js`）：⏰ 按钮与任务列表挂 `conversation.input.right` / `conversation.input.dock` 槽位；侧边栏面板挂 `sidebar.footer.action`（与 usage-stats 同型）；会话跳转用 `sessions.open(sessionId)`；经只读状态路由 `GET /plugin-data/dsh-scheduled-send/state` 轮询宿主状态
- **边界诚实声明**：dsh 宿主进程停止期间任务不会发送，重启后自动补发

## 🔒 隐私

- **无遥测**：不发起任何统计、上报或第三方网络请求
- **数据本地**：任务仅持久化在本机 `<dataDir>/tasks.json`，不上传任何内容；状态路由响应不携带任何凭据

## ⚠️ 已知限制

- 不支持重复规则（每日/每周）——单个任务一次性触发
- 不支持指定模型发送（曾实现，因切换可靠性问题移除；计划以更可靠的宿主 API 重做）；旧任务的 `model` 字段被忽略，照常投递
- 到点投递要求创建时的会话在 DSH 宿主中存在；不活跃则保留任务，恢复即补发

## 🛠️ 开发

```bash
npm install
npm test            # 88 项测试全绿（node --test，红绿 TDD 全程）
npm run build       # 重建客户端 bundle（改 src/client-*.js 后必须执行）
```

纯 JS、零运行时依赖（DSH 能力全部内联实现，无需 peerDependencies）。结构：`src/scheduler.js`（持久化队列/补发/退避）、`src/delivery.js`（kind:'user' 气泡注入）、`src/host-routes.js`（state/schedule 路由）、`src/client-core.js`（纯逻辑）、`src/client-view.js`（⏰ 按钮 + dock + 侧边栏面板）、`lib/client.js`（构建产物）。

已收录 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 列表（workflow 分类）。功能建议 / 缺陷欢迎到 [Issues](https://github.com/OTTTTTO/dsh-scheduled-send/issues)。

## ⭐ Star History

<a href="https://star-history.com/#OTTTTTO/dsh-scheduled-send&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=OTTTTTO/dsh-scheduled-send&type=Date&theme=dark" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=OTTTTTO/dsh-scheduled-send&type=Date" />
  </picture>
</a>

---

<div align="center">
  <sub>MIT License · Built for the <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> ecosystem</sub>
</div>
