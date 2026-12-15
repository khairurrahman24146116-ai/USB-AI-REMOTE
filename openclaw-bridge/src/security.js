// security.js - verifikasi token bridge secara constant-time.
'use strict';

const crypto = require('node:crypto');

function timingSafeEqualToken(expectedToken, providedToken) {
  if (typeof expectedToken !== 'string' || typeof providedToken !== 'string') {
    return false;
  }
  if (expectedToken.length === 0 || providedToken.length === 0) {
    return false;
  }

  const expected = Buffer.from(expectedToken, 'utf8');
  const provided = Buffer.from(providedToken, 'utf8');
  const length = Math.max(expected.length, provided.length);
  const paddedExpected = Buffer.alloc(length);
  const paddedProvided = Buffer.alloc(length);
  expected.copy(paddedExpected);
  provided.copy(paddedProvided);

  const equalContent = crypto.timingSafeEqual(paddedExpected, paddedProvided);
  return equalContent && expected.length === provided.length;
}

function getHeader(req, name) {
  if (!req) {
    return null;
  }
  if (typeof req.get === 'function') {
    const value = req.get(name);
    if (typeof value === 'string') {
      return value;
    }
  }
  const headers = req.headers;
  if (!headers || typeof headers !== 'object') {
    return null;
  }
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase());
  if (!key) {
    return null;
  }
  const value = headers[key];
  if (Array.isArray(value)) {
    return typeof value[0] === 'string' ? value[0] : null;
  }
  return typeof value === 'string' ? value : null;
}

function extractBearer(headerValue) {
  if (typeof headerValue !== 'string') {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  if (!match) {
    return null;
  }
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

function extractToken(req) {
  const bearer = extractBearer(getHeader(req, 'authorization'));
  if (bearer !== null) {
    return { token: bearer, source: 'header' };
  }

  const body = req ? req.body : null;
  if (body && typeof body === 'object' && typeof body.token === 'string' && body.token.length > 0) {
    return { token: body.token, source: 'body' };
  }

  return null;
}

function isAuthorized(req, expectedToken) {
  const extracted = extractToken(req);
  if (!extracted) {
    return false;
  }
  return timingSafeEqualToken(expectedToken, extracted.token);
}

function assertDistinctTokens(bridgeToken, esp32Token) {
  if (bridgeToken && esp32Token && timingSafeEqualToken(bridgeToken, esp32Token)) {
    throw new Error('BRIDGE_TOKEN harus berbeda dari ESP32_TOKEN');
  }
}

module.exports = {
  assertDistinctTokens,
  extractBearer,
  extractToken,
  isAuthorized,
  timingSafeEqualToken,
};
