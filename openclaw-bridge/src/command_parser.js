// command_parser.js - validasi ketat dan normalisasi aksi dari LLM.
// Semua aksi yang keluar dari modul ini hanya berisi field yang diizinkan.
'use strict';

const {
  COMMANDS,
  KEYS,
  MEDIA,
  MOUSE_BUTTONS,
  LIMITS,
} = require('./whitelist');

const ASCII_TYPE_RE = /^[\x20-\x7E\r\n\t]+$/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asString(value) {
  return typeof value === 'string' ? value : null;
}

function normalizeKey(value) {
  const text = asString(value);
  return text === null ? null : text.trim().toUpperCase();
}

function normalizeButton(value) {
  const text = asString(value);
  return text === null ? null : text.trim().toLowerCase();
}

function isRangedInt(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function sanitizeAction(raw) {
  if (!isPlainObject(raw)) {
    return { ok: false, reason: 'not_object' };
  }

  const cmd = asString(raw.cmd);
  if (cmd === null || !COMMANDS.has(cmd)) {
    return { ok: false, reason: 'bad_cmd' };
  }

  if (cmd === 'key') {
    const key = normalizeKey(raw.key);
    if (key === null || !KEYS.has(key)) {
      return { ok: false, reason: 'bad_key' };
    }
    return { ok: true, action: { cmd, key } };
  }

  if (cmd === 'combo') {
    if (!Array.isArray(raw.keys)) {
      return { ok: false, reason: 'keys_not_array' };
    }
    if (raw.keys.length < 1 || raw.keys.length > LIMITS.maxComboKeys) {
      return { ok: false, reason: 'bad_combo_length' };
    }
    const keys = [];
    const seen = new Set();
    for (const item of raw.keys) {
      const key = normalizeKey(item);
      if (key === null || !KEYS.has(key) || seen.has(key)) {
        return { ok: false, reason: 'bad_combo_key' };
      }
      seen.add(key);
      keys.push(key);
    }
    return { ok: true, action: { cmd, keys } };
  }

  if (cmd === 'type') {
    const text = asString(raw.text);
    if (text === null || text.length === 0) {
      return { ok: false, reason: 'bad_text' };
    }
    if (text.length > LIMITS.maxTypeChars) {
      return { ok: false, reason: 'text_too_long' };
    }
    if (!ASCII_TYPE_RE.test(text)) {
      return { ok: false, reason: 'text_non_ascii' };
    }
    return { ok: true, action: { cmd, text } };
  }

  if (cmd === 'media') {
    const key = normalizeKey(raw.key);
    if (key === null || !MEDIA.has(key)) {
      return { ok: false, reason: 'bad_media' };
    }
    return { ok: true, action: { cmd, key } };
  }

  if (cmd === 'mouse_move') {
    if (!isRangedInt(raw.dx, -LIMITS.mouseRange, LIMITS.mouseRange)
      || !isRangedInt(raw.dy, -LIMITS.mouseRange, LIMITS.mouseRange)) {
      return { ok: false, reason: 'bad_mouse_move' };
    }
    return { ok: true, action: { cmd, dx: raw.dx, dy: raw.dy } };
  }

  if (cmd === 'mouse_click') {
    const button = normalizeButton(raw.button);
    if (button === null || !MOUSE_BUTTONS.has(button)) {
      return { ok: false, reason: 'bad_button' };
    }
    return { ok: true, action: { cmd, button } };
  }

  if (cmd === 'mouse_scroll') {
    if (!isRangedInt(raw.amount, -LIMITS.mouseRange, LIMITS.mouseRange)) {
      return { ok: false, reason: 'bad_amount' };
    }
    return { ok: true, action: { cmd, amount: raw.amount } };
  }

  return { ok: false, reason: 'bad_cmd' };
}

function sanitizeActions(rawActions, options = {}) {
  let maxActions = LIMITS.maxActions;
  if (Number.isInteger(options.maxActions)) {
    maxActions = Math.max(0, Math.min(LIMITS.maxActions, options.maxActions));
  }

  if (!Array.isArray(rawActions)) {
    return { actions: [], dropped: 0, reason: 'actions_not_array' };
  }

  const actions = [];
  let dropped = 0;

  for (const raw of rawActions) {
    const result = sanitizeAction(raw);
    if (!result.ok || actions.length >= maxActions) {
      dropped += 1;
      continue;
    }
    actions.push(result.action);
  }

  return { actions, dropped };
}

function sanitizeReply(value, maxChars = 2000) {
  if (typeof value !== 'string') {
    return '';
  }
  const max = Number.isInteger(maxChars) && maxChars > 0 ? maxChars : 2000;
  const cleaned = Array.from(value)
    .filter((ch) => {
      const code = ch.codePointAt(0);
      return code === 0x09 || code === 0x0a || (code >= 0x20 && code !== 0x7f);
    })
    .join('');
  return cleaned.trim().slice(0, max);
}

function extractJson(text) {
  if (typeof text !== 'string') {
    return null;
  }

  let candidate = text.trim();
  if (!candidate) {
    return null;
  }

  candidate = candidate
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(candidate);
  } catch {
    // Lanjut ke pemindaian objek JSON pertama yang seimbang.
  }

  const start = candidate.indexOf('{');
  if (start === -1) {
    return null;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < candidate.length; i += 1) {
    const ch = candidate[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(candidate.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

function parseLlmResponse(text, options = {}) {
  const parsed = isPlainObject(text) ? text : extractJson(text);

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      error: 'invalid_json',
      reply: 'Maaf, respons model tidak valid.',
      actions: [],
      dropped: 0,
    };
  }

  const result = sanitizeActions(parsed.actions, options);
  const reply = sanitizeReply(parsed.reply, options.maxReplyChars);
  const fallbackReply = result.actions.length > 0
    ? 'Perintah siap dijalankan.'
    : 'Tidak ada aksi.';

  return {
    ok: true,
    reply: reply || fallbackReply,
    actions: result.actions,
    dropped: result.dropped,
  };
}

module.exports = {
  extractJson,
  parseLlmResponse,
  sanitizeAction,
  sanitizeActions,
  sanitizeReply,
};
