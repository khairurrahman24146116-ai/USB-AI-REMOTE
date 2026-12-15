'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  extractJson,
  parseLlmResponse,
  sanitizeAction,
  sanitizeActions,
} = require('../src/command_parser');

test('key dinormalisasi ke huruf besar', () => {
  assert.deepEqual(sanitizeAction({ cmd: 'key', key: 'a' }).action, {
    cmd: 'key',
    key: 'A',
  });
  assert.equal(sanitizeAction({ cmd: 'key', key: 'NOPE' }).ok, false);
});

test('media wajib memakai field key', () => {
  assert.deepEqual(sanitizeAction({ cmd: 'media', key: 'vol_up' }).action, {
    cmd: 'media',
    key: 'VOL_UP',
  });
  assert.equal(sanitizeAction({ cmd: 'media', media: 'VOL_UP' }).ok, false);
});

test('combo memvalidasi isi, panjang, dan duplikat', () => {
  assert.deepEqual(sanitizeAction({ cmd: 'combo', keys: ['ctrl', 'c'] }).action, {
    cmd: 'combo',
    keys: ['CTRL', 'C'],
  });
  assert.equal(sanitizeAction({ cmd: 'combo', keys: [] }).ok, false);
  assert.equal(sanitizeAction({ cmd: 'combo', keys: ['CTRL', 'CTRL'] }).ok, false);
  assert.equal(sanitizeAction({
    cmd: 'combo',
    keys: ['CTRL', 'ALT', 'SHIFT', 'GUI', 'A', 'B', 'C'],
  }).ok, false);
});

test('type membatasi panjang dan karakter ASCII', () => {
  assert.equal(sanitizeAction({ cmd: 'type', text: 'a'.repeat(256) }).ok, true);
  assert.equal(sanitizeAction({ cmd: 'type', text: 'a'.repeat(257) }).ok, false);
  assert.equal(sanitizeAction({ cmd: 'type', text: '' }).ok, false);
  assert.equal(sanitizeAction({ cmd: 'type', text: 'baris1\nbaris2\t!' }).ok, true);
  assert.equal(sanitizeAction({ cmd: 'type', text: 'héllo' }).ok, false);
  assert.equal(sanitizeAction({ cmd: 'type', text: 'emoji 😀' }).ok, false);
});

test('aksi mouse memvalidasi range dan menormalkan button', () => {
  assert.deepEqual(sanitizeAction({ cmd: 'mouse_move', dx: 127, dy: -127 }).action, {
    cmd: 'mouse_move',
    dx: 127,
    dy: -127,
  });
  assert.equal(sanitizeAction({ cmd: 'mouse_move', dx: 128, dy: 0 }).ok, false);
  assert.equal(sanitizeAction({ cmd: 'mouse_move', dx: 1.5, dy: 0 }).ok, false);
  assert.deepEqual(sanitizeAction({ cmd: 'mouse_click', button: 'LefT' }).action, {
    cmd: 'mouse_click',
    button: 'left',
  });
  assert.equal(sanitizeAction({ cmd: 'mouse_click', button: 'back' }).ok, false);
  assert.deepEqual(sanitizeAction({ cmd: 'mouse_scroll', amount: -127 }).action, {
    cmd: 'mouse_scroll',
    amount: -127,
  });
  assert.equal(sanitizeAction({ cmd: 'mouse_scroll', amount: 128 }).ok, false);
});

test('aksi hanya membawa field yang diizinkan', () => {
  const result = sanitizeAction({
    cmd: 'key',
    key: 'a',
    raw: 'teks mentah',
    extra: { nested: true },
  });
  assert.deepEqual(result.action, { cmd: 'key', key: 'A' });
});

test('maksimal 10 aksi valid; sisanya dibuang', () => {
  const raw = Array.from({ length: 12 }, () => ({ cmd: 'key', key: 'A' }));
  const result = sanitizeActions(raw);
  assert.equal(result.actions.length, 10);
  assert.equal(result.dropped, 2);
});

test('campuran aksi valid dan tidak valid', () => {
  const result = sanitizeActions([
    { cmd: 'key', key: 'ENTER' },
    { cmd: 'key', key: 'NOPE' },
    { cmd: 'media', key: 'VOL_UP' },
    { cmd: 'media', media: 'MUTE' },
    { cmd: 'mouse_move', dx: 128, dy: 0 },
    { cmd: 'mouse_scroll', amount: 2 },
  ]);
  assert.deepEqual(result.actions, [
    { cmd: 'key', key: 'ENTER' },
    { cmd: 'media', key: 'VOL_UP' },
    { cmd: 'mouse_scroll', amount: 2 },
  ]);
  assert.equal(result.dropped, 3);
});

test('extractJson menerima markdown fence dan teks pembungkus', () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Jawaban: {"a":1} selesai'), { a: 1 });
  assert.equal(extractJson('bukan json'), null);
});

test('parseLlmResponse menghasilkan reply dan actions yang aman', () => {
  const result = parseLlmResponse(
    'Jawaban: {"reply":"Siap.","actions":[{"cmd":"type","text":"halo","junk":1}]} selesai',
  );
  assert.equal(result.ok, true);
  assert.equal(result.reply, 'Siap.');
  assert.deepEqual(result.actions, [{ cmd: 'type', text: 'halo' }]);
  assert.equal(result.dropped, 0);
});

test('parseLlmResponse menolak JSON yang tidak valid tanpa meneruskan teks', () => {
  const result = parseLlmResponse('ini bukan JSON');
  assert.equal(result.ok, false);
  assert.deepEqual(result.actions, []);
  assert.equal(result.reply, 'Maaf, respons model tidak valid.');
});

test('parseLlmResponse membatasi reply dan menghapus karakter kontrol', () => {
  const result = parseLlmResponse(
    '{"reply":"a\\u0000b\\u0007c","actions":[]}',
    { maxReplyChars: 2 },
  );
  assert.equal(result.reply, 'ab');
  assert.deepEqual(result.actions, []);
});

test('parseLlmResponse memberi fallback reply saat actions kosong', () => {
  const result = parseLlmResponse('{"reply":"","actions":[]}');
  assert.equal(result.reply, 'Tidak ada aksi.');
});
