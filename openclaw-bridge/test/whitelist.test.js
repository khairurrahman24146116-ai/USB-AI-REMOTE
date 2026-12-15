'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  RAW,
  COMMANDS,
  KEYS,
  MEDIA,
  MOUSE_BUTTONS,
  LIMITS,
} = require('../src/whitelist');

const firmwareDir = path.join(__dirname, '..', '..', 'firmware-esp32s3', 'src');
const cpp = fs.readFileSync(path.join(firmwareDir, 'hid_controller.cpp'), 'utf8');
const configHeader = fs.readFileSync(path.join(firmwareDir, 'config.h'), 'utf8');

function extractMap(marker) {
  const pattern = new RegExp(
    `const\\s+\\w+\\s+${marker}\\s*\\[\\]\\s*=\\s*\\{([\\s\\S]*?)\\n\\};`,
  );
  const match = cpp.match(pattern);
  assert.ok(match, `${marker} tidak ditemukan di hid_controller.cpp`);
  return [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]);
}

function sorted(values) {
  return [...values].sort();
}

test('whitelist tombol bridge sinkron dengan firmware', () => {
  const expected = new Set(extractMap('KEY_MAP'));
  assert.match(cpp, /c >= 'A' && c <= 'Z'/);
  assert.match(cpp, /c >= '0' && c <= '9'/);
  for (const char of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') {
    expected.add(char);
  }
  assert.deepEqual(sorted(KEYS), sorted(expected));
});

test('whitelist media bridge sinkron dengan firmware', () => {
  assert.deepEqual(sorted(MEDIA), sorted(extractMap('MEDIA_MAP')));
  assert.equal(RAW.mediaField, 'key');
  assert.match(cpp, /execMedia[\s\S]*?cmd\["key"\]/);
});

test('whitelist cmd bridge sinkron dengan dispatch firmware', () => {
  const commands = [...cpp.matchAll(/name\s*==\s*"([^"]+)"/g)].map((item) => item[1]);
  assert.deepEqual(sorted(COMMANDS), sorted(new Set(commands)));
});

test('whitelist tombol mouse bridge sinkron dengan firmware', () => {
  const buttons = [...cpp.matchAll(/button\s*==\s*"([^"]+)"/g)].map((item) => item[1]);
  assert.deepEqual(sorted(MOUSE_BUTTONS), sorted(new Set(buttons)));
});

test('batas parser sinkron dengan firmware', () => {
  const typeLimit = configHeader.match(/#define\s+MAX_TYPE_CHARS\s+(\d+)/);
  assert.ok(typeLimit, 'MAX_TYPE_CHARS tidak ditemukan');
  assert.equal(LIMITS.maxTypeChars, Number(typeLimit[1]));

  const comboLimit = cpp.match(/MAX_COMBO_KEYS\s*=\s*(\d+)/);
  assert.ok(comboLimit, 'MAX_COMBO_KEYS tidak ditemukan');
  assert.equal(LIMITS.maxComboKeys, Number(comboLimit[1]));

  const moveRange = cpp.match(/dx\s*<\s*-(\d+)\s*\|\|\s*dx\s*>\s*(\d+)/);
  assert.ok(moveRange, 'batas dx tidak ditemukan');
  assert.equal(LIMITS.mouseRange, Number(moveRange[1]));
  assert.equal(Number(moveRange[1]), Number(moveRange[2]));

  assert.equal(LIMITS.maxActions, 10);
});
