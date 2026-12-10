// Localization for dsh-scheduled-send.
//
// The web client registers these dictionaries through the DSH locale service
// (ctx.locale.register(NS, { zh, en }) plus a per-locale `ru` registration) and
// every slot entry declares `locale: NS`, so the renderer hands the component a
// `t()` seat bound to the active UI language. DSH resolves a language's fallback
// chain and ends it at `en`, so a user whose UI language has no dictionary of
// its own reads the English copy — no navigator sniffing, no separate switch,
// and switching the DSH language re-renders the copy live.
//
// Templates use {named} placeholders filled by fillTemplate() instead of
// string concatenation, so word order stays translatable.

/** Namespace registered with the DSH locale service. */
export const NS = 'dsh-scheduled-send';

/** 简体中文词典（键集的事实来源）。 */
export const zh = {
  'button.label': '⏰ 定时',
  'button.title': '定时发送',
  'button.badge': '⏳ 定时发送中',
  'popover.title': '定时发送',
  'popover.timeLabel': '发送时间（默认当前 +5 分钟）',
  'popover.confirm': '确认',
  'popover.submitting': '提交中…',
  'common.cancel': '取消',
  'common.close': '关闭',
  'error.empty': '输入框内容为空，请先输入要定时发送的内容',
  'error.past': '发送时间必须是未来时间',
  'dock.errorPrefix': '⚠ 加载失败，显示上一次列表：',
  'dock.sendsIn': '{countdown}后发送',
  'dock.others': '其余 {n} 条定时任务 ⌄',
  'dock.summary': '{n} 条定时任务 ⌄',
  'dock.collapse': '收起 ⌃',
  'panel.title': '⏰ 定时任务',
  'panel.titleShort': '定时任务',
  'panel.pending': '{n} 条待发送',
  'panel.empty': '暂无定时任务',
  'panel.emptyHint': '在会话输入框点击 ⏰ 定时 即可创建',
  'panel.emptyContent': '(空内容)',
  'panel.sessionMissing': '会话不存在',
  'panel.rowOpen': '打开对应会话',
  'panel.rowDead': '会话不存在，仅可取消',
  'panel.sendsIn': '⏳ {countdown}后发送',
  'panel.more': '仅显示最近 {shown} 条（共 {total} 条）',
  'settings.wake': '无活跃会话时也投递',
  'settings.wakeHint': '到点自动唤醒该会话再投递（会启动一次模型回合）',
  'countdown.soon': '即将发送',
  'countdown.days': '{d}天{h}小时',
  'countdown.hours': '{h}小时{m}分',
  'countdown.minutes': '{m}分{s}秒',
  'countdown.seconds': '{s}秒',
};

/**
 * English dictionary — the baseline every other UI language falls back to,
 * and the built-in copy when no locale seat is available at all.
 */
export const en = {
  'button.label': '⏰ Schedule',
  'button.title': 'Schedule send',
  'button.badge': '⏳ Scheduling',
  'popover.title': 'Schedule send',
  'popover.timeLabel': 'Send at (default: now + 5 min)',
  'popover.confirm': 'Confirm',
  'popover.submitting': 'Submitting…',
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'error.empty': 'The composer is empty. Type the message you want to schedule.',
  'error.past': 'Pick a send time in the future.',
  'dock.errorPrefix': '⚠ Could not load scheduled sends; showing the last known list: ',
  'dock.sendsIn': '{countdown} left',
  'dock.others': '{n} more scheduled ⌄',
  'dock.summary': '{n} scheduled ⌄',
  'dock.collapse': 'Collapse ⌃',
  'panel.title': '⏰ Scheduled sends',
  'panel.titleShort': 'Scheduled sends',
  'panel.pending': '{n} pending',
  'panel.empty': 'No scheduled sends',
  'panel.emptyHint': 'Click ⏰ Schedule in the composer to create one',
  'panel.emptyContent': '(empty)',
  'panel.sessionMissing': 'Conversation unavailable',
  'panel.rowOpen': 'Open the conversation',
  'panel.rowDead': 'Conversation unavailable — you can only cancel',
  'panel.sendsIn': '⏳ {countdown} left',
  'panel.more': 'Showing the latest {shown} of {total}',
  'settings.wake': 'Deliver without a live agent',
  'settings.wakeHint': 'Wake the conversation at send time and deliver there. Starts a model turn.',
  'countdown.soon': 'Sending now',
  'countdown.days': '{d}d {h}h',
  'countdown.hours': '{h}h {m}m',
  'countdown.minutes': '{m}m {s}s',
  'countdown.seconds': '{s}s',
};

/**
 * Русский словарь (полный набор ключей). Регистрируется отдельным вызовом
 * `ctx.locale.register(NS, 'ru', ru)`: русский — встроенная локаль DSH, поэтому
 * её цепочка отката заканчивается на `en` и другие языки без словаря по-прежнему
 * получают английский.
 */
export const ru = {
  'button.label': '⏰ Запланировать',
  'button.title': 'Отложенная отправка',
  'button.badge': '⏳ Планирование',
  'popover.title': 'Отложенная отправка',
  'popover.timeLabel': 'Время отправки (по умолчанию сейчас +5 мин)',
  'popover.confirm': 'Подтвердить',
  'popover.submitting': 'Отправка…',
  'common.cancel': 'Отмена',
  'common.close': 'Закрыть',
  'error.empty': 'Поле ввода пустое. Введите текст, который нужно отправить позже.',
  'error.past': 'Время отправки должно быть в будущем.',
  'dock.errorPrefix': '⚠ Не удалось загрузить список; показан последний известный: ',
  'dock.sendsIn': 'через {countdown}',
  'dock.others': 'ещё {n} запланировано ⌄',
  'dock.summary': '{n} запланировано ⌄',
  'dock.collapse': 'Свернуть ⌃',
  'panel.title': '⏰ Отложенные отправки',
  'panel.titleShort': 'Отложенные отправки',
  'panel.pending': '{n} в очереди',
  'panel.empty': 'Отложенных отправок нет',
  'panel.emptyHint': 'Нажмите ⏰ Запланировать в поле ввода, чтобы создать',
  'panel.emptyContent': '(пусто)',
  'panel.sessionMissing': 'Сессия недоступна',
  'panel.rowOpen': 'Открыть этот диалог',
  'panel.rowDead': 'Сессии нет — можно только отменить',
  'panel.sendsIn': '⏳ через {countdown}',
  'panel.more': 'Показаны последние {shown} из {total}',
  'settings.wake': 'Доставлять без активного агента',
  'settings.wakeHint': 'Разбудить диалог в момент отправки и доставить туда. Запустит ход модели.',
  'countdown.soon': 'Отправляется сейчас',
  'countdown.days': '{d} д {h} ч',
  'countdown.hours': '{h} ч {m} мин',
  'countdown.minutes': '{m} мин {s} с',
  'countdown.seconds': '{s} с',
};

/**
 * Fill {named} placeholders in a dictionary template. Unknown placeholders are
 * left literally in place so a missing value never blanks the whole label.
 * @param {string} template dictionary value
 * @param {Record<string, string|number>} [vars]
 */
export function fillTemplate(template, vars) {
  if (typeof template !== 'string') return '';
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match);
}

/** Built-in copy used when the locale seat is unavailable: English. */
export function builtinT(key) {
  const value = en[key];
  return typeof value === 'string' ? value : key;
}
