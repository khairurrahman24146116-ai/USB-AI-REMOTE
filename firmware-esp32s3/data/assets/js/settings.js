// settings.js - penyimpanan konfigurasi UI. Tidak pernah mengirim token ke log.
export const STORAGE_KEY = 'usbAiRemote.v2';
const LEGACY_KEY = 'usbAiRemote';

export const DEFAULT_SETTINGS = Object.freeze({
  espIp: '',
  aiEndpoint: '',
  espToken: '',
  bridgeToken: '',
  sensitivity: 2,
});

function storageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeParse(raw) {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

export function normalizeEspIp(value) {
  let raw = String(value ?? '').trim();
  if (!raw) return '';
  raw = raw.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  raw = raw.split('/')[0].trim();
  return raw;
}

export function normalizeBridgeEndpoint(value) {
  let raw = String(value ?? '').trim();
  if (!raw) return '';
  if (!/^https?:\/\//i.test(raw)) raw = `http://${raw}`;

  let url;
  try {
    url = new URL(raw);
  } catch {
    return raw.replace(/\/+$/, '');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return raw.replace(/\/+$/, '');
  }

  url.pathname = url.pathname.replace(/\/agent\/?$/i, '/api/chat');
  if (url.pathname === '/' || url.pathname === '') url.pathname = '/api/chat';
  url.pathname = url.pathname.replace(/\/+$/, '');
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

export function deriveHealthUrl(endpoint) {
  const normalized = normalizeBridgeEndpoint(endpoint);
  if (!normalized) return '';
  try {
    const url = new URL(normalized);
    url.pathname = '/health';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
}

export function deriveVoiceUrl(endpoint) {
  const normalized = normalizeBridgeEndpoint(endpoint);
  if (!normalized) return '';
  try {
    const url = new URL(normalized);
    url.pathname = url.pathname.replace(/\/chat$/, '/voice');
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return normalized.replace(/\/chat$/, '/voice');
  }
}

export function espBaseUrl(settings) {
  const ip = normalizeEspIp(settings && settings.espIp);
  return ip ? `http://${ip}` : '';
}

export function espEndpoint(settings, path) {
  const suffix = String(path || '').startsWith('/') ? path : `/${path || ''}`;
  return `${espBaseUrl(settings)}${suffix}`;
}

function clampSensitivity(value) {
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.sensitivity;
  return Math.min(4, Math.max(1, Math.round(n * 2) / 2));
}

export function sanitizeSettings(raw = {}) {
  return {
    espIp: normalizeEspIp(raw.espIp),
    aiEndpoint: normalizeBridgeEndpoint(raw.aiEndpoint),
    espToken: typeof raw.espToken === 'string' ? raw.espToken.trim() : '',
    bridgeToken: typeof raw.bridgeToken === 'string' ? raw.bridgeToken.trim() : '',
    sensitivity: clampSensitivity(raw.sensitivity),
  };
}

export function loadSettings() {
  const stored = safeParse(storageGet(STORAGE_KEY));
  if (stored) return sanitizeSettings({ ...DEFAULT_SETTINGS, ...stored });

  const legacy = safeParse(storageGet(LEGACY_KEY));
  if (!legacy) return { ...DEFAULT_SETTINGS };

  const migrated = sanitizeSettings({
    ...DEFAULT_SETTINGS,
    espIp: normalizeEspIp(legacy.ip) === '192.168.4.1' ? '' : legacy.ip,
    aiEndpoint: legacy.ai,
    espToken: typeof legacy.token === 'string' ? legacy.token : '',
    bridgeToken: '',
  });

  storageSet(STORAGE_KEY, JSON.stringify(migrated));
  return migrated;
}

export function saveSettings(settings) {
  const clean = sanitizeSettings(settings);
  storageSet(STORAGE_KEY, JSON.stringify(clean));
  return clean;
}

export function saveSensitivity(settings, value) {
  return saveSettings({ ...settings, sensitivity: value });
}
