// api.js - klien HTTP untuk ESP32 dan bridge AI. Semua error dinormalisasi.
import { deriveHealthUrl, deriveVoiceUrl, espEndpoint } from './settings.js';

const TIMEOUTS = {
  status: 3500,
  execute: 5000,
  chat: 60000,
  health: 3000,
};

const MESSAGES = {
  unauthorized: 'Token salah atau kosong (401). Periksa pengaturan.',
  invalid_json: 'JSON ditolak perangkat.',
  payload_too_large: 'Payload terlalu besar (maks 2 KB untuk ESP32).',
  prompt_too_large: 'Prompt terlalu panjang untuk bridge.',
  invalid_prompt: 'Prompt kosong atau tidak valid.',
  invalid_cmd: 'Field cmd tidak valid.',
  missing_cmd: 'Perintah tidak memiliki cmd.',
  unknown_cmd: 'Perintah tidak dikenal firmware.',
  invalid_key: 'Nama tombol tidak ada di whitelist firmware.',
  invalid_keys: 'Daftar keys tidak valid.',
  empty_combo: 'Combo tidak boleh kosong.',
  too_many_keys: 'Combo maksimal 6 tombol.',
  invalid_key_type: 'Tipe nama tombol salah.',
  invalid_text: 'Field text tidak valid.',
  empty_text: 'Teks kosong.',
  text_too_long: 'Teks maksimal 256 karakter ASCII.',
  text_non_ascii: 'Teks hanya boleh ASCII printable, newline, atau tab.',
  type_timeout: 'Mengetik melewati batas waktu firmware.',
  invalid_media: 'Media key tidak valid.',
  invalid_button: 'Tombol mouse harus left, right, atau middle.',
  invalid_mouse_move: 'dx dan dy harus berupa integer.',
  dx_out_of_range: 'dx di luar rentang -127..127.',
  dy_out_of_range: 'dy di luar rentang -127..127.',
  invalid_amount: 'amount harus berupa integer.',
  amount_out_of_range: 'Scroll di luar rentang -127..127.',
  storage_error: 'Penyimpanan perangkat gagal.',
  setup_only_in_ap: 'Setup Wi-Fi hanya bisa saat mode AP.',
  invalid_ssid: 'Nama Wi-Fi tidak valid.',
  invalid_password: 'Password Wi-Fi minimal 8 karakter.',
  invalid_token: 'Token API tidak valid.',
  busy: 'ESP32 sibuk. Coba lagi.',
  timeout: 'Timeout. Perangkat tidak merespons.',
  network: 'Tidak bisa terhubung. Cek IP, token, dan jaringan.',
  hid_not_ready: 'HID belum siap. Cek kabel USB ESP32 ke PC target.',
  hid_unavailable: 'HID tidak tersedia di firmware.',
  key_send_failed: 'Gagal mengirim tombol.',
  media_send_failed: 'Gagal mengirim media.',
  llm_error: 'Bridge gagal menghubungi LLM.',
  invalid_llm_response: 'Respons LLM tidak valid.',
  not_found: 'Endpoint tidak ditemukan (404).',
  missing_endpoint: 'Endpoint AI belum diisi di Pengaturan.',
  invalid_action: 'Aksi UI tidak valid.',
  invalid_response: 'Respons perangkat tidak valid.',
  http_401: 'Token salah atau kosong (401). Periksa pengaturan.',
  http_403: 'Akses ditolak (403).',
  http_404: 'Endpoint tidak ditemukan (404).',
  http_413: 'Payload terlalu besar (413).',
  http_500: 'Server error (500).',
};

export class ApiError extends Error {
  constructor(code, message, status = 0, data = null) {
    super(message || MESSAGES[code] || code || 'Kesalahan tidak dikenal');
    this.name = 'ApiError';
    this.code = code || 'unknown';
    this.status = status;
    this.data = data;
  }
}

export function describeError(error) {
  if (!error) return MESSAGES.network;
  const code = String(error.code || '');
  const base = code.split(':')[0];
  if (MESSAGES[base]) return MESSAGES[base];
  if (error.message) return error.message;
  return 'Kesalahan tidak dikenal';
}

export function errorCode(error) {
  return error && error.code ? String(error.code) : 'unknown';
}

export function isBusy(error) {
  return errorCode(error).split(':')[0] === 'busy';
}

export function isUnauthorized(error) {
  return errorCode(error).split(':')[0] === 'unauthorized';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function codeFromBody(data, status) {
  if (data && typeof data.error === 'string' && data.error) return data.error;
  if (data && typeof data.code === 'string' && data.code) return data.code;
  return `http_${status}`;
}

async function readBody(response) {
  let text = '';
  try {
    text = await response.text();
  } catch {
    text = '';
  }
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  return { data, text };
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new ApiError('timeout', MESSAGES.timeout);
    }
    if (error instanceof ApiError) throw error;
    throw new ApiError('network', MESSAGES.network);
  } finally {
    clearTimeout(timer);
  }
}

function authHeaders(token, contentType) {
  const headers = {};
  if (contentType) headers['Content-Type'] = contentType;
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function getJson(url, token, timeoutMs) {
  const response = await fetchWithTimeout(
    url,
    { method: 'GET', headers: authHeaders(token) },
    timeoutMs,
  );
  const { data } = await readBody(response);
  if (!response.ok) {
    const code = codeFromBody(data, response.status);
    throw new ApiError(code, MESSAGES[code], response.status, data);
  }
  if (!data || data.ok !== true) {
    const code = data && data.error ? String(data.error) : 'invalid_response';
    throw new ApiError(code, MESSAGES[code], response.status, data);
  }
  return data;
}

export async function getStatus(settings, options = {}) {
  const url = espEndpoint(settings, '/api/status');
  return getJson(url, settings.espToken, options.timeout ?? TIMEOUTS.status);
}

export async function executeAction(settings, action, options = {}) {
  if (!action || typeof action !== 'object' || typeof action.cmd !== 'string' || !action.cmd) {
    throw new ApiError('invalid_action', MESSAGES.invalid_action);
  }
  if (action.cmd === 'delay') {
    throw new ApiError('invalid_action', 'Delay harus ditangani di UI, bukan dikirim ke ESP32.');
  }

  const url = espEndpoint(settings, '/api/execute');
  const response = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: authHeaders(settings.espToken, 'text/plain;charset=UTF-8'),
      body: JSON.stringify(action),
    },
    options.timeout ?? TIMEOUTS.execute,
  );
  const { data } = await readBody(response);

  if (!response.ok) {
    const code = codeFromBody(data, response.status);
    throw new ApiError(code, MESSAGES[code], response.status, data);
  }
  if (!data || data.ok !== true) {
    const code = data && data.error ? String(data.error) : 'invalid_response';
    throw new ApiError(code, MESSAGES[code], response.status, data);
  }
  return data;
}

export async function resetWifi(settings, options = {}) {
  const url = espEndpoint(settings, '/api/wifi/reset');
  const response = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: authHeaders(settings.espToken),
    },
    options.timeout ?? TIMEOUTS.execute,
  );
  const { data } = await readBody(response);

  if (!response.ok) {
    const code = codeFromBody(data, response.status);
    throw new ApiError(code, MESSAGES[code], response.status, data);
  }
  if (!data || data.ok !== true) {
    const code = data && data.error ? String(data.error) : 'invalid_response';
    throw new ApiError(code, MESSAGES[code], response.status, data);
  }
  return data;
}

export async function sendVoice(settings, audioBlob, options = {}) {
  const url = deriveVoiceUrl(settings && settings.aiEndpoint);
  if (!url) throw new ApiError('missing_endpoint', MESSAGES.missing_endpoint);
  if (!audioBlob || typeof audioBlob.size !== 'number' || audioBlob.size <= 0) {
    throw new ApiError('invalid_audio', 'Audio kosong atau tidak valid.');
  }

  const contentType = audioBlob.type || 'audio/webm';
  const response = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: authHeaders(settings.bridgeToken, contentType),
      body: audioBlob,
    },
    options.timeout ?? TIMEOUTS.chat,
  );
  const { data } = await readBody(response);

  if (!response.ok) {
    const code = codeFromBody(data, response.status);
    const fallback = {
      stt_not_configured: 'STT belum dikonfigurasi di bridge.',
      stt_error: 'Bridge gagal mentranskripsi audio.',
      invalid_audio: 'Audio tidak valid.',
      transcript_empty: 'Suara tidak dikenali.',
      transcript_too_large: 'Hasil transkrip terlalu panjang.',
      unsupported_audio: 'Format audio tidak didukung.',
    }[code];
    throw new ApiError(code, MESSAGES[code] || fallback, response.status, data);
  }
  if (!data || typeof data.reply !== 'string' || !Array.isArray(data.actions) || typeof data.transcript !== 'string') {
    throw new ApiError('invalid_response', MESSAGES.invalid_response, response.status, data);
  }
  for (const action of data.actions) {
    if (!action || typeof action !== 'object' || typeof action.cmd !== 'string') {
      throw new ApiError('invalid_response', 'Bridge mengirim aksi yang tidak valid.', response.status, data);
    }
  }
  return { reply: data.reply, actions: data.actions, transcript: data.transcript };
}

export async function sendChat(settings, prompt, options = {}) {
  const endpoint = settings && settings.aiEndpoint ? settings.aiEndpoint : '';
  if (!endpoint) throw new ApiError('missing_endpoint', MESSAGES.missing_endpoint);
  if (typeof prompt !== 'string' || prompt.trim().length === 0) {
    throw new ApiError('invalid_prompt', MESSAGES.invalid_prompt);
  }

  const history = Array.isArray(options.history)
    ? options.history
      .filter((item) => item
        && (item.role === 'user' || item.role === 'assistant')
        && typeof item.content === 'string'
        && item.content.trim() !== '')
      .slice(-6)
      .map((item) => ({ role: item.role, content: item.content.trim() }))
    : [];
  const payload = { prompt: prompt.trim() };
  if (history.length > 0) {
    payload.history = history;
  }

  const response = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: authHeaders(settings.bridgeToken, 'text/plain;charset=UTF-8'),
      body: JSON.stringify(payload),
    },
    options.timeout ?? TIMEOUTS.chat,
  );
  const { data } = await readBody(response);

  if (!response.ok) {
    const code = codeFromBody(data, response.status);
    throw new ApiError(code, MESSAGES[code], response.status, data);
  }
  if (!data || typeof data.reply !== 'string' || !Array.isArray(data.actions)) {
    throw new ApiError('invalid_response', MESSAGES.invalid_response, response.status, data);
  }

  for (const action of data.actions) {
    if (!action || typeof action !== 'object' || typeof action.cmd !== 'string') {
      throw new ApiError('invalid_response', 'Bridge mengirim aksi yang tidak valid.', response.status, data);
    }
  }

  return { reply: data.reply, actions: data.actions };
}

export async function pingBridge(settings, options = {}) {
  const url = deriveHealthUrl(settings && settings.aiEndpoint);
  if (!url) throw new ApiError('missing_endpoint', MESSAGES.missing_endpoint);
  return getJson(url, '', options.timeout ?? TIMEOUTS.health);
}

export { sleep };
