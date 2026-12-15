'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  assertDistinctTokens,
  extractBearer,
  extractToken,
  isAuthorized,
  timingSafeEqualToken,
} = require('../src/security');

test('perbandingan token constant-time', () => {
  assert.equal(timingSafeEqualToken('abc', 'abc'), true);
  assert.equal(timingSafeEqualToken('abc', 'abd'), false);
  assert.equal(timingSafeEqualToken('abc', 'abc '), false);
  assert.equal(timingSafeEqualToken('abc', 'abcd'), false);
  assert.equal(timingSafeEqualToken('', ''), false);
  assert.equal(timingSafeEqualToken(null, 'abc'), false);
  assert.equal(timingSafeEqualToken('x'.repeat(1000), 'x'.repeat(1000)), true);
});

test('Bearer header diekstrak case-insensitive', () => {
  assert.equal(extractBearer('Bearer abc'), 'abc');
  assert.equal(extractBearer('bearer   abc   '), 'abc');
  assert.equal(extractBearer('Basic abc'), null);
  assert.equal(extractBearer('Bearer   '), null);
  assert.equal(extractBearer(null), null);
});

test('token bisa dari header atau body', () => {
  assert.deepEqual(
    extractToken({
      headers: { authorization: 'Bearer header-token' },
      body: { token: 'body-token' },
    }),
    { token: 'header-token', source: 'header' },
  );
  assert.deepEqual(
    extractToken({ headers: {}, body: { token: 'body-token' } }),
    { token: 'body-token', source: 'body' },
  );
  assert.deepEqual(
    extractToken({
      headers: { authorization: 'Basic nope' },
      body: { token: 'body-token' },
    }),
    { token: 'body-token', source: 'body' },
  );
  assert.equal(extractToken({ headers: {}, body: {} }), null);
});

test('isAuthorized menerima token yang cocok saja', () => {
  assert.equal(isAuthorized({
    headers: { authorization: 'Bearer right' },
    body: {},
  }, 'right'), true);
  assert.equal(isAuthorized({
    headers: {},
    body: { token: 'right' },
  }, 'right'), true);
  assert.equal(isAuthorized({
    headers: { authorization: 'Bearer wrong' },
    body: {},
  }, 'right'), false);
  assert.equal(isAuthorized({ headers: {}, body: {} }, 'right'), false);
});

test('BRIDGE_TOKEN harus berbeda dari ESP32_TOKEN', () => {
  assert.throws(() => assertDistinctTokens('sama', 'sama'), /berbeda/);
  assert.doesNotThrow(() => assertDistinctTokens('bridge', 'esp32'));
  assert.doesNotThrow(() => assertDistinctTokens('', ''));
});
