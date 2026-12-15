// whitelist.js - sumber tunggal whitelist HID untuk bridge.
// Isi hid_whitelist.json disinkronkan dengan firmware lewat test/whitelist.test.js.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const RAW = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'hid_whitelist.json'), 'utf8'),
);

const COMMANDS = new Set(RAW.commands);
const KEYS = new Set(RAW.keys);
const MEDIA = new Set(RAW.media);
const MOUSE_BUTTONS = new Set(RAW.mouseButtons);
const LIMITS = Object.freeze({
  maxActions: RAW.limits.maxActions,
  maxTypeChars: RAW.limits.maxTypeChars,
  maxComboKeys: RAW.limits.maxComboKeys,
  mouseRange: RAW.limits.mouseRange,
});

module.exports = {
  RAW,
  COMMANDS,
  KEYS,
  MEDIA,
  MOUSE_BUTTONS,
  LIMITS,
};
