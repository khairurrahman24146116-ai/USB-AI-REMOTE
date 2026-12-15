// stt_client.js - transkripsi audio ke teks lewat endpoint OpenAI-compatible
// (/audio/transcriptions). Cocok untuk OpenAI Whisper, Groq Whisper, dll.
'use strict';

const AUDIO_EXTENSIONS = {
  'audio/webm': 'webm',
  'video/webm': 'webm',
  'audio/ogg': 'ogg',
  'application/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'video/mp4': 'mp4',
  'audio/x-m4a': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/aac': 'aac',
  'audio/opus': 'opus',
};

class SttError extends Error {
  constructor(message, { provider = '', status = 0, providerMessage = '' } = {}) {
    super(message);
    this.name = 'SttError';
    this.provider = provider;
    this.status = status;
    this.providerMessage = providerMessage;
  }
}

function joinEndpoint(baseUrl, path) {
  const base = String(baseUrl ?? '').replace(/\/+$/, '');
  return `${base}${path}`;
}

function normalizeContentType(raw) {
  return String(raw ?? '').split(';')[0].trim().toLowerCase();
}

function audioExtension(contentType) {
  const type = normalizeContentType(contentType);
  if (AUDIO_EXTENSIONS[type]) return AUDIO_EXTENSIONS[type];
  if (!type.startsWith('audio/') && type !== 'video/webm' && type !== 'video/mp4') return '';
  return type.slice('audio/'.length).replace(/[^a-z0-9]/g, '').slice(0, 12) || 'webm';
}

function truncateText(text, max) {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max)}...` : value;
}

function redactSecret(text, secret) {
  let value = String(text ?? '');
  if (secret) value = value.split(secret).join('[redacted]');
  return value;
}

function extractProviderMessage(bodyText) {
  try {
    const data = JSON.parse(bodyText);
    const candidates = [
      data && data.error && data.error.message,
      data && data.error,
      data && data.message,
      data && data.detail,
    ];
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && candidate.trim() !== '') {
        return candidate.trim();
      }
    }
  } catch {
    // Bukan JSON; pakai teks mentah.
  }
  return String(bodyText ?? '').trim();
}

function createSttClient(config = {}, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const enabled = Boolean(config.enabled && config.apiKey && config.baseUrl && config.model);

  async function transcribe(audio, contentType) {
    if (!enabled) {
      throw new SttError('STT belum dikonfigurasi', { provider: config.provider || 'stt' });
    }
    if (!audio || !Number.isFinite(audio.length) || audio.length === 0) {
      throw new SttError('Audio kosong', { provider: config.provider || 'stt' });
    }

    const extension = audioExtension(contentType);
    if (!extension) {
      throw new SttError('Tipe audio tidak didukung', { provider: config.provider || 'stt' });
    }

    const form = new FormData();
    form.append('file', new Blob([audio], { type: normalizeContentType(contentType) }), `voice.${extension}`);
    form.append('model', config.model);
    form.append('response_format', 'json');
    if (config.language) form.append('language', config.language);

    const url = joinEndpoint(config.baseUrl, '/audio/transcriptions');
    let response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${config.apiKey}`,
        },
        body: form,
        signal: AbortSignal.timeout(config.timeoutMs),
      });
    } catch {
      throw new SttError('Gagal menghubungi layanan STT', { provider: config.provider || 'stt' });
    }

    const bodyText = await response.text();
    if (!response.ok) {
      const providerMessage = truncateText(
        redactSecret(extractProviderMessage(bodyText), config.apiKey),
        300,
      );
      throw new SttError(`Layanan STT mengembalikan HTTP ${response.status}`, {
        provider: config.provider || 'stt',
        status: response.status,
        providerMessage,
      });
    }

    let data;
    try {
      data = JSON.parse(bodyText);
    } catch {
      throw new SttError('Respons STT bukan JSON', { provider: config.provider || 'stt' });
    }

    if (!data || typeof data.text !== 'string' || data.text.trim() === '') {
      throw new SttError('STT tidak menghasilkan teks', { provider: config.provider || 'stt' });
    }

    return data.text.trim();
  }

  return Object.freeze({
    enabled,
    provider: config.provider || 'stt',
    model: config.model || '',
    transcribe,
  });
}

module.exports = {
  SttError,
  audioExtension,
  createSttClient,
};
