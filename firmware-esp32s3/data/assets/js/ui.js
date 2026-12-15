// ui.js - manipulasi DOM. Tidak berisi token atau aturan firmware.
const $ = (id) => document.getElementById(id);

const TOAST_CLASSES = {
  info: ['border-cyan-400/40', 'text-cyan-100'],
  ok: ['border-emerald-400/40', 'text-emerald-200'],
  err: ['border-red-400/40', 'text-red-200'],
  warn: ['border-amber-400/40', 'text-amber-200'],
};

let toastTimer = null;

export function showToast(message, type = 'info', duration = 2400) {
  const el = $('toast');
  if (!el) return;
  el.textContent = String(message ?? '');
  el.classList.remove('opacity-0', '-translate-y-3');
  el.classList.add('opacity-100', 'translate-y-0');
  for (const classes of Object.values(TOAST_CLASSES)) {
    el.classList.remove(...classes);
  }
  el.classList.add('border', ...(TOAST_CLASSES[type] || TOAST_CLASSES.info));

  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('opacity-0', '-translate-y-3');
    el.classList.remove('opacity-100', 'translate-y-0');
  }, duration);
}

export function iconElement(name, className = 'w-5 h-5') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', `icon ${className}`);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.appendChild(use);
  return svg;
}

export function setTab(name) {
  const tabs = ['chat', 'macros', 'pad'];
  if (!tabs.includes(name)) return;
  for (const tab of tabs) {
    const view = $(`tab-${tab}`);
    if (view) view.classList.toggle('active', tab === name);
  }
  for (const button of document.querySelectorAll('#nav [data-tab]')) {
    const active = button.dataset.tab === name;
    button.classList.toggle('bg-cyan-400/15', active);
    button.classList.toggle('text-cyan-300', active);
    button.classList.toggle('text-slate-400', !active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  }
}

export function setStatus(kind, state, textOverride) {
  const map = {
    esp: { dot: 'dotEsp', text: 'txtEsp', label: 'ESP32', on: 'Connected', off: 'Disconnected', wait: 'Menghubungkan...' },
    ai: { dot: 'dotAi', text: 'txtAi', label: 'AI Bridge', on: 'Online', off: 'Offline', wait: 'Menghubungkan...' },
  };
  const entry = map[kind];
  if (!entry) return;
  const dot = $(entry.dot);
  const label = $(entry.text);
  const visual = state === 'on' || state === 'off' ? state : 'wait';
  if (dot) dot.className = `dot ${visual}`;
  if (label) label.textContent = textOverride || `${entry.label}: ${entry[visual]}`;
}

export function setEspMeta(text) {
  const el = $('espMeta');
  if (el) el.textContent = text || '-';
}

export function showHidWarning(show, text) {
  const el = $('hidWarn');
  if (!el) return;
  el.classList.toggle('hidden', !show);
  el.classList.toggle('flex', Boolean(show));
  if (show && text) {
    const label = $('hidWarnText');
    if (label) label.textContent = text;
  }
}

function scrollChat() {
  const log = $('chatLog');
  if (log) log.scrollTop = log.scrollHeight;
}

export function addChatMessage(role, text, options = {}) {
  const log = $('chatLog');
  if (!log) return null;

  const row = document.createElement('div');
  row.className = role === 'user' ? 'flex justify-end bubble-in' : 'flex justify-start bubble-in';

  const bubble = document.createElement('div');
  if (role === 'user') {
    bubble.className = 'max-w-[85%] rounded-2xl rounded-br-md px-3 py-2 text-sm bg-gradient-to-br from-indigo-500 to-cyan-500 text-white whitespace-pre-wrap break-words';
  } else {
    bubble.className = 'max-w-[92%] rounded-2xl rounded-bl-md px-3 py-2 text-sm glass whitespace-pre-wrap break-words';
  }

  if (options.variant === 'status') {
    bubble.classList.add('text-[11px]', 'font-mono', 'text-cyan-200/80');
  }
  if (options.variant === 'error') {
    bubble.classList.add('text-red-200', 'border', 'border-red-400/30');
  }

  if (options.typing) {
    bubble.classList.add('typing', 'text-cyan-300', 'w-fit');
    for (let i = 0; i < 3; i += 1) {
      const dot = document.createElement('span');
      dot.className = 'inline-block';
      dot.textContent = '.';
      bubble.appendChild(dot);
    }
  } else if (options.badge) {
    const badge = document.createElement('span');
    badge.className = 'local-badge';
    badge.textContent = String(options.badge);
    bubble.appendChild(badge);
    const body = document.createElement('div');
    body.textContent = String(text ?? '');
    bubble.appendChild(body);
  } else {
    bubble.textContent = String(text ?? '');
  }

  row.appendChild(bubble);
  log.appendChild(row);
  scrollChat();
  return bubble;
}

export function addTyping() {
  const bubble = addChatMessage('ai', '', { typing: true });
  return {
    bubble,
    remove() {
      if (bubble && bubble.parentElement) bubble.parentElement.remove();
    },
  };
}

export function renderChips(items, onPick) {
  const container = $('chips');
  if (!container) return;
  container.textContent = '';
  for (const text of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tap glass rounded-full px-3 py-1.5 text-xs whitespace-nowrap text-slate-300';
    button.textContent = text;
    button.addEventListener('click', () => onPick(text));
    container.appendChild(button);
  }
}

export function renderMacros(macros, onRun) {
  const grid = $('macroGrid');
  if (!grid) return;
  grid.textContent = '';
  for (const macro of macros) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.macroId = macro.id;
    button.className = 'tap glass rounded-2xl aspect-square flex flex-col items-center justify-center gap-1.5 border-cyan-400/10 px-1 text-center';
    button.title = macro.sub || macro.label;

    button.appendChild(iconElement(macro.icon || 'terminal', 'w-6 h-6 text-cyan-300'));

    const label = document.createElement('span');
    label.className = 'text-xs font-medium leading-tight';
    label.textContent = macro.label;
    button.appendChild(label);

    const sub = document.createElement('span');
    sub.className = 'text-[10px] text-slate-500 font-mono leading-tight';
    sub.textContent = macro.sub || '';
    button.appendChild(sub);

    button.addEventListener('click', () => onRun(macro, button));
    grid.appendChild(button);
  }
}

export function fillSettingsForm(settings) {
  const values = {
    setEspIp: settings.espIp,
    setAiEndpoint: settings.aiEndpoint,
    setEspToken: settings.espToken,
    setBridgeToken: settings.bridgeToken,
  };
  for (const [id, value] of Object.entries(values)) {
    const input = $(id);
    if (input) input.value = value || '';
  }
}

export function readSettingsForm() {
  return {
    espIp: $('setEspIp') ? $('setEspIp').value : '',
    aiEndpoint: $('setAiEndpoint') ? $('setAiEndpoint').value : '',
    espToken: $('setEspToken') ? $('setEspToken').value : '',
    bridgeToken: $('setBridgeToken') ? $('setBridgeToken').value : '',
  };
}

export function openModal() {
  const modal = $('modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

export function closeModal() {
  const modal = $('modal');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

export function setSensitivityLabel(value) {
  const label = $('sensVal');
  if (label) label.textContent = String(value);
}

export function setButtonBusy(button, busy) {
  if (!button) return;
  button.disabled = Boolean(busy);
  button.classList.toggle('opacity-60', Boolean(busy));
  button.classList.toggle('cursor-wait', Boolean(busy));
}
