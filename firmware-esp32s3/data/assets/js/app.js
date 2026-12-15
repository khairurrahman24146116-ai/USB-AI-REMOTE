import * as api from './api.js';
import {
  loadSettings,
  saveSettings,
  saveSensitivity,
  sanitizeSettings,
} from './settings.js';
import { MACROS, runMacro } from './macros.js';
import { LOCAL_BADGE, matchLocalCommand } from './local.js';
import { createTouchpad } from './touchpad.js';
import {
  createSpeechInput,
  createSpeechOutput,
  createVoiceRecorder,
  describeSpeechError,
  isRecordingSupported,
  isSpeechInputSupported,
  speechInputHint,
} from './voice.js';
import * as ui from './ui.js';

const $ = (id) => document.getElementById(id);

const CHAT_CHIPS = [
  'Kunci layar laptop',
  'Slide berikutnya',
  'Naikkan volume',
  'Buka terminal',
  'Tampilkan desktop',
  'Screenshot layar',
  'Buka Notepad dan tulis halo dunia',
  'Buka browser dan cari berita hari ini',
];

const state = {
  settings: loadSettings(),
  polling: false,
  chatBusy: false,
  chatHistory: [],
  touchpad: null,
  speech: null,
  voiceInput: null,
  voiceRecorder: null,
};

const MAX_HISTORY_MESSAGES = 6;
const MAX_HISTORY_CHARS = 1600;
const MAX_HISTORY_CONTENT_CHARS = 700;

let pollTimer = null;

function rememberChat(role, content) {
  const text = String(content ?? '').trim().slice(0, MAX_HISTORY_CONTENT_CHARS);
  if (!text) return;

  state.chatHistory.push({ role, content: text });
  while (
    state.chatHistory.length > MAX_HISTORY_MESSAGES
    || state.chatHistory.reduce((sum, item) => sum + item.content.length, 0) > MAX_HISTORY_CHARS
  ) {
    state.chatHistory.shift();
  }
}

function actionLabel(action) {
  if (action.cmd === 'key') return `key ${action.key}`;
  if (action.cmd === 'combo') return `combo ${(action.keys || []).join('+')}`;
  if (action.cmd === 'media') return `media ${action.key}`;
  if (action.cmd === 'mouse_click') return `klik ${action.button}`;
  if (action.cmd === 'mouse_scroll') return `scroll ${action.amount}`;
  if (action.cmd === 'mouse_move') return `gerak ${action.dx},${action.dy}`;
  if (action.cmd === 'type') {
    const text = String(action.text ?? '');
    return `type "${text.length > 28 ? `${text.slice(0, 28)}...` : text}"`;
  }
  return String(action.cmd || 'aksi');
}

async function sendAction(action) {
  return api.executeAction(state.settings, action);
}

async function sendActionWithRetry(action) {
  try {
    return await sendAction(action);
  } catch (error) {
    if (!api.isBusy(error)) throw error;
    await api.sleep(300);
    return sendAction(action);
  }
}

async function pollStatus() {
  if (state.polling) return;
  state.polling = true;
  const settings = state.settings;

  const [espResult, aiResult] = await Promise.allSettled([
    api.getStatus(settings, { timeout: 3000 }),
    settings.aiEndpoint
      ? api.pingBridge(settings, { timeout: 3000 })
      : Promise.reject(new api.ApiError('missing_endpoint', 'Endpoint AI belum diisi')),
  ]);

  if (espResult.status === 'fulfilled') {
    const data = espResult.value;
    const hid = data.hid === true;
    if (hid) {
      ui.setStatus('esp', 'on');
    } else {
      ui.setStatus('esp', 'warn', 'ESP32: HID off');
    }
    const mode = String(data.mode || '?').toUpperCase();
    const ip = data.ip || '-';
    ui.setEspMeta(`Mode ${mode} | IP ${ip}`);
    ui.showHidWarning(!hid);
  } else {
    ui.setStatus('esp', 'off');
    ui.setEspMeta(api.describeError(espResult.reason));
    ui.showHidWarning(false);
  }

  if (aiResult.status === 'fulfilled') {
    ui.setStatus('ai', 'on');
  } else if (api.errorCode(aiResult.reason) === 'missing_endpoint') {
    ui.setStatus('ai', 'off', 'AI Bridge: mode lokal');
  } else {
    ui.setStatus('ai', 'off');
  }

  state.polling = false;
}

function refreshSettingsForm() {
  ui.fillSettingsForm(state.settings);
  const sens = $('sens');
  if (sens) sens.value = String(state.settings.sensitivity);
  ui.setSensitivityLabel(state.settings.sensitivity);
}

function openSettings() {
  refreshSettingsForm();
  ui.openModal();
}

function closeSettings() {
  ui.closeModal();
}

async function testConnection() {
  const button = $('testConnection');
  const candidate = sanitizeSettings({
    ...ui.readSettingsForm(),
    sensitivity: state.settings.sensitivity,
  });

  ui.setButtonBusy(button, true);
  try {
    const [esp, bridge] = await Promise.allSettled([
      api.getStatus(candidate, { timeout: 3500 }),
      api.pingBridge(candidate, { timeout: 3500 }),
    ]);

    const espText = esp.status === 'fulfilled'
      ? 'ESP32: OK'
      : `ESP32: gagal (${api.describeError(esp.reason)})`;
    const bridgeText = bridge.status === 'fulfilled'
      ? 'Bridge: OK'
      : `Bridge: gagal (${api.describeError(bridge.reason)})`;
    const allOk = esp.status === 'fulfilled' && bridge.status === 'fulfilled';
    ui.showToast(`${espText} | ${bridgeText}`, allOk ? 'ok' : 'err', 4200);
  } finally {
    ui.setButtonBusy(button, false);
  }
}

async function resetWifi() {
  const button = $('resetWifi');
  if (!window.confirm('ESP32 akan restart ke mode AP. Sambungkan ke Wi-Fi USB-AI-REMOTE lalu buka http://192.168.4.1/setup. Lanjutkan?')) {
    return;
  }

  ui.setButtonBusy(button, true);
  try {
    await api.resetWifi(state.settings);
    ui.showToast('ESP32 restart ke mode AP. Sambungkan ke USB-AI-REMOTE.', 'ok', 5000);
  } catch (error) {
    ui.showToast(api.describeError(error), 'err');
  } finally {
    ui.setButtonBusy(button, false);
  }
}

function saveConnectionSettings() {
  state.settings = saveSettings({
    ...ui.readSettingsForm(),
    sensitivity: state.settings.sensitivity,
  });
  state.chatHistory = [];
  refreshSettingsForm();
  closeSettings();
  ui.showToast('Pengaturan disimpan', 'ok');
  void pollStatus();
}

const ACTION_DELAY_MS = {
  comboGuiR: 600,
  companionHotkey: 400,
  appEnter: 1200,
  default: 150,
};

function isComboGuiR(action) {
  if (!action || action.cmd !== 'combo' || !Array.isArray(action.keys)) return false;
  const keys = action.keys.map((key) => String(key).toUpperCase());
  return keys.length === 2 && keys.includes('GUI') && keys.includes('R');
}

function isComboCompanionHotkey(action) {
  if (!action || action.cmd !== 'combo' || !Array.isArray(action.keys)) return false;
  const keys = action.keys.map((key) => String(key).toUpperCase());
  return keys.length === 3 && keys.includes('CTRL') && keys.includes('ALT') && keys.includes('J');
}

function isAppLaunchEnter(action, previousAction) {
  if (!action || action.cmd !== 'key') return false;
  if (String(action.key ?? '').toUpperCase() !== 'ENTER') return false;
  return Boolean(previousAction && previousAction.cmd === 'type');
}

function actionDelayMs(action, previousAction) {
  if (isComboGuiR(action)) return ACTION_DELAY_MS.comboGuiR;
  if (isComboCompanionHotkey(action)) return ACTION_DELAY_MS.companionHotkey;
  if (isAppLaunchEnter(action, previousAction)) return ACTION_DELAY_MS.appEnter;
  return ACTION_DELAY_MS.default;
}

async function executeChatActions(actions) {
  if (!actions.length) return;
  const lines = [];
  ui.addChatMessage('ai', `Menjalankan ${actions.length} aksi...`, { variant: 'status' });

  let previousAction = null;
  for (let i = 0; i < actions.length; i += 1) {
    const action = actions[i];
    const number = i + 1;

    if (action.cmd === 'delay') {
      const ms = Math.min(3000, Math.max(0, Number(action.ms) || 0));
      await api.sleep(ms);
      lines.push(`${number}. delay ${ms} ms`);
      continue;
    }

    try {
      const result = await sendActionWithRetry(action);
      if (result && result.ok === false) {
        throw new api.ApiError(result.error || 'action_failed', 'Aksi gagal dijalankan.');
      }
      lines.push(`${number}. ${actionLabel(action)} - OK`);
    } catch (error) {
      lines.push(`${number}. ${actionLabel(action)} - GAGAL: ${api.describeError(error)}`);
      break;
    }

    const nextAction = actions[i + 1];
    if (nextAction && nextAction.cmd !== 'delay') {
      await api.sleep(actionDelayMs(action, previousAction));
    }
    previousAction = action;
  }

  ui.addChatMessage('ai', lines.join('\n'), { variant: 'status' });
  void pollStatus();
}

function speakReply(text) {
  if (state.speech) state.speech.speak(text);
}

function updateTtsButton() {
  const button = $('ttsBtn');
  if (!button) return;
  const supported = Boolean(state.speech?.supported);
  const enabled = supported && state.speech.isEnabled();
  button.disabled = !supported;
  button.classList.toggle('opacity-40', !supported);
  button.classList.toggle('text-cyan-300', enabled);
  button.classList.toggle('text-slate-500', !enabled);
  button.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  button.title = supported
    ? (enabled ? 'Matikan suara jawaban' : 'Aktifkan suara jawaban')
    : 'Browser tidak mendukung suara jawaban';
  const icon = button.querySelector('use');
  if (icon) icon.setAttribute('href', enabled ? '#i-volume-2' : '#i-volume-x');
}

async function runLocalPrompt(prompt) {
  const local = matchLocalCommand(prompt);
  ui.addChatMessage('ai', local.reply, { badge: LOCAL_BADGE });
  speakReply(local.reply);
  if (local.actions.length) {
    await executeChatActions(local.actions);
  }
}

async function sendChatPrompt(rawPrompt) {
  const prompt = String(rawPrompt ?? '').trim();
  if (!prompt || state.chatBusy) return;

  if (state.speech) state.speech.cancel();
  const form = $('chatForm');
  const input = $('chatInput');
  const sendButton = form ? form.querySelector('button[type="submit"]') : null;

  state.chatBusy = true;
  ui.setButtonBusy(sendButton, true);
  ui.addChatMessage('user', prompt);
  if (input) input.value = '';
  const typing = ui.addTyping();

  try {
    if (!state.settings.aiEndpoint) {
      typing.remove();
      ui.setStatus('ai', 'off', 'AI Bridge: mode lokal');
      await runLocalPrompt(prompt);
      return;
    }

    try {
      const history = state.chatHistory.slice();
      const result = await api.sendChat(state.settings, prompt, { history });
      typing.remove();
      ui.setStatus('ai', 'on');
      rememberChat('user', prompt);
      rememberChat('assistant', result.reply || 'Selesai.');
      ui.addChatMessage('ai', result.reply || 'Selesai.');
      speakReply(result.reply || 'Selesai.');
      await executeChatActions(result.actions || []);
    } catch (error) {
      typing.remove();
      const code = api.errorCode(error);
      if (code === 'network' || code === 'timeout') ui.setStatus('ai', 'off');
      const reason = api.describeError(error).replace(/\.\s*$/, '');
      ui.addChatMessage(
        'ai',
        `Bridge tidak tersedia (${reason}). Beralih ke mode lokal tanpa AI.`,
        { variant: 'status' },
      );
      await runLocalPrompt(prompt);
    }
  } finally {
    state.chatBusy = false;
    ui.setButtonBusy(sendButton, false);
  }
}

async function sendVoiceNote(audioBlob, durationMs = 0) {
  if (!audioBlob || audioBlob.size === 0 || state.chatBusy) return;
  if (!state.settings.aiEndpoint) {
    ui.showToast('Endpoint AI belum diisi di Pengaturan', 'err');
    return;
  }

  if (state.speech) state.speech.cancel();
  const seconds = Math.max(1, Math.round(durationMs / 1000));
  ui.addChatMessage('user', `Voice note (${seconds} dtk)`);
  const typing = ui.addTyping();
  state.chatBusy = true;
  try {
    const result = await api.sendVoice(state.settings, audioBlob);
    typing.remove();
    ui.setStatus('ai', 'on');
    if (result.transcript) {
      rememberChat('user', result.transcript);
      ui.addChatMessage('ai', `Terdengar: ${result.transcript}`, { variant: 'status' });
    }
    rememberChat('assistant', result.reply || 'Selesai.');
    ui.addChatMessage('ai', result.reply || 'Selesai.');
    speakReply(result.reply || 'Selesai.');
    await executeChatActions(result.actions || []);
  } catch (error) {
    typing.remove();
    const code = api.errorCode(error);
    if (code === 'network' || code === 'timeout') ui.setStatus('ai', 'off');
    ui.addChatMessage('ai', `VN gagal: ${api.describeError(error)}`, { variant: 'error' });
    ui.showToast(api.describeError(error), 'err', 4200);
  } finally {
    state.chatBusy = false;
  }
}

function setupVoiceNote() {
  const button = $('vnBtn');
  if (!button) return;
  if (!isRecordingSupported()) {
    button.classList.add('opacity-40');
    button.addEventListener('click', () => {
      ui.showToast(window.isSecureContext ? 'Perekaman VN tidak didukung browser ini' : speechInputHint(), 'err', 5000);
    });
    return;
  }

  state.voiceRecorder = createVoiceRecorder({
    maxMs: 60000,
    onStart: () => {
      state.speech?.cancel();
      button.classList.add('glow-cyan', 'bg-emerald-400/20');
      button.setAttribute('aria-pressed', 'true');
      ui.showToast('Merekam VN... tekan lagi untuk kirim.', 'ok', 1800);
    },
    onStop: (blob, durationMs) => {
      button.classList.remove('glow-cyan', 'bg-emerald-400/20');
      button.setAttribute('aria-pressed', 'false');
      void sendVoiceNote(blob, durationMs);
    },
    onError: (message) => {
      button.classList.remove('glow-cyan', 'bg-emerald-400/20');
      button.setAttribute('aria-pressed', 'false');
      ui.showToast(message || 'Perekaman VN gagal', 'err', 4200);
    },
  });

  button.addEventListener('click', () => {
    if (!state.voiceRecorder) return;
    if (state.voiceRecorder.isRecording()) {
      state.voiceRecorder.stop();
      return;
    }
    if (state.chatBusy) return;
    if (!window.isSecureContext) {
      ui.showToast(speechInputHint(), 'warn', 5000);
    }
    void state.voiceRecorder.start();
  });
}

function setVoiceButtonListening(button, listening) {
  if (!button) return;
  button.classList.toggle('glow-cyan', listening);
  button.classList.toggle('bg-cyan-400/20', listening);
  button.setAttribute('aria-pressed', listening ? 'true' : 'false');
}

function setupVoice() {
  state.speech = createSpeechOutput({ lang: 'id-ID' });
  const ttsButton = $('ttsBtn');
  if (ttsButton) {
    ttsButton.addEventListener('click', () => {
      if (!state.speech?.supported) return;
      const enabled = state.speech.setEnabled(!state.speech.isEnabled());
      updateTtsButton();
      ui.showToast(enabled ? 'Suara jawaban aktif' : 'Suara jawaban dimatikan', 'ok');
    });
  }
  updateTtsButton();

  const button = $('micBtn');
  if (!button) return;
  if (!isSpeechInputSupported()) {
    button.classList.add('opacity-40');
    button.addEventListener('click', () => {
      ui.showToast(
        window.isSecureContext
          ? 'Voice command tidak didukung browser ini'
          : speechInputHint(),
        'err',
        5000,
      );
    });
    return;
  }

  const input = $('chatInput');
  state.voiceInput = createSpeechInput({
    lang: 'id-ID',
    onTranscript: (transcript) => {
      if (input) input.value = transcript;
    },
    onStart: () => {
      state.speech?.cancel();
      setVoiceButtonListening(button, true);
      if (window.isSecureContext) ui.showToast('Mendengarkan... ucapkan perintah.', 'ok', 1800);
    },
    onEnd: (transcript) => {
      setVoiceButtonListening(button, false);
      const value = String(transcript ?? '').trim();
      if (value) {
        const form = $('chatForm');
        if (form) form.requestSubmit();
      }
    },
    onError: (message, code) => {
      setVoiceButtonListening(button, false);
      if (code === 'aborted') return;
      const type = code === 'no-speech' ? 'warn' : 'err';
      ui.showToast(message || describeSpeechError(code), type, 4600);
    },
  });

  button.addEventListener('click', () => {
    if (!state.voiceInput) return;
    if (state.voiceInput.isListening()) {
      state.voiceInput.stop();
      return;
    }
    state.speech?.cancel();
    if (!window.isSecureContext) {
      ui.showToast(speechInputHint(), 'warn', 5000);
    }
    state.voiceInput.start();
  });
}

function setupMacros() {
  ui.renderMacros(MACROS, async (macro, button) => {
    if (button.disabled) return;
    ui.setButtonBusy(button, true);
    try {
      await runMacro(macro, sendAction);
      ui.showToast(`${macro.label}: selesai`, 'ok');
    } catch (error) {
      ui.showToast(api.describeError(error), 'err', 3600);
    } finally {
      ui.setButtonBusy(button, false);
      void pollStatus();
    }
  });
}

function setupTouchpad() {
  state.touchpad = createTouchpad({
    pad: $('pad'),
    stat: $('padStat'),
    getSensitivity: () => state.settings.sensitivity,
    execute: (action) => api.executeAction(state.settings, action),
    onError: (error) => {
      if (!api.isBusy(error)) ui.showToast(api.describeError(error), 'err');
    },
  });
}

function setupMouseButtons() {
  for (const button of document.querySelectorAll('[data-mouse-click]')) {
    button.addEventListener('click', async () => {
      try {
        await sendActionWithRetry({ cmd: 'mouse_click', button: button.dataset.mouseClick });
        ui.showToast(`Klik ${button.dataset.mouseClick}`, 'ok');
      } catch (error) {
        ui.showToast(api.describeError(error), 'err');
      }
      void pollStatus();
    });
  }

  for (const button of document.querySelectorAll('[data-mouse-scroll]')) {
    button.addEventListener('click', async () => {
      const amount = Number.parseInt(button.dataset.mouseScroll, 10);
      try {
        await sendActionWithRetry({ cmd: 'mouse_scroll', amount: Number.isFinite(amount) ? amount : 0 });
        ui.showToast(`Scroll ${amount}`, 'ok');
      } catch (error) {
        ui.showToast(api.describeError(error), 'err');
      }
      void pollStatus();
    });
  }
}

function setupKeyButtons() {
  for (const button of document.querySelectorAll('[data-key]')) {
    button.addEventListener('click', async () => {
      const key = button.dataset.key;
      try {
        await sendActionWithRetry({ cmd: 'key', key });
        ui.showToast(`${key}: terkirim`, 'ok');
      } catch (error) {
        ui.showToast(api.describeError(error), 'err');
      }
      void pollStatus();
    });
  }
}

function setupTextSender() {
  const button = $('sendText');
  const box = $('typeBox');
  if (!button || !box) return;

  button.addEventListener('click', async () => {
    const text = box.value;
    if (!text) {
      ui.showToast('Teks masih kosong', 'warn');
      return;
    }
    if (text.length > 256) {
      ui.showToast('Teks maksimal 256 karakter', 'err');
      return;
    }
    if (!/^[\x20-\x7E\r\n\t]*$/.test(text)) {
      ui.showToast('Teks hanya boleh ASCII printable, newline, atau tab', 'err');
      return;
    }

    ui.setButtonBusy(button, true);
    try {
      await sendActionWithRetry({ cmd: 'type', text });
      ui.showToast('Teks terkirim', 'ok');
      box.value = '';
    } catch (error) {
      ui.showToast(api.describeError(error), 'err');
    } finally {
      ui.setButtonBusy(button, false);
      void pollStatus();
    }
  });
}

function setupSensitivity() {
  const input = $('sens');
  if (!input) return;
  input.value = String(state.settings.sensitivity);
  ui.setSensitivityLabel(state.settings.sensitivity);
  input.addEventListener('input', () => {
    const value = Number.parseFloat(input.value);
    state.settings = saveSensitivity(state.settings, value);
    ui.setSensitivityLabel(state.settings.sensitivity);
  });
}

function bindEvents() {
  for (const button of document.querySelectorAll('#nav [data-tab]')) {
    button.addEventListener('click', () => ui.setTab(button.dataset.tab));
  }

  const openButton = $('openSettings');
  if (openButton) openButton.addEventListener('click', openSettings);
  const closeButton = $('closeSettings');
  if (closeButton) closeButton.addEventListener('click', closeSettings);
  const modal = $('modal');
  if (modal) {
    modal.addEventListener('click', (event) => {
      if (event.target === modal) closeSettings();
    });
  }
  const saveButton = $('saveSettings');
  if (saveButton) saveButton.addEventListener('click', saveConnectionSettings);
  const testButton = $('testConnection');
  if (testButton) testButton.addEventListener('click', testConnection);
  const resetWifiButton = $('resetWifi');
  if (resetWifiButton) resetWifiButton.addEventListener('click', resetWifi);

  const form = $('chatForm');
  if (form) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const input = $('chatInput');
      void sendChatPrompt(input ? input.value : '');
    });
  }

  ui.renderChips(CHAT_CHIPS, (text) => {
    const input = $('chatInput');
    if (input) input.value = '';
    void sendChatPrompt(text);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeSettings();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void pollStatus();
  });
  window.addEventListener('online', () => void pollStatus());
}

async function init() {
  ui.setTab('chat');
  bindEvents();
  setupVoice();
  setupVoiceNote();
  setupMacros();
  setupTouchpad();
  setupMouseButtons();
  setupKeyButtons();
  setupTextSender();
  setupSensitivity();
  refreshSettingsForm();
  void pollStatus();
  pollTimer = window.setInterval(() => void pollStatus(), 5000);
}

init().catch((error) => {
  ui.showToast(`UI gagal dimulai: ${api.describeError(error)}`, 'err', 5000);
  if (pollTimer) window.clearInterval(pollTimer);
});
