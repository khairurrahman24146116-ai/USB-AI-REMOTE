#pragma once
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
  AUTH_TOKEN_OK = 0,
  AUTH_TOKEN_EMPTY_CONFIG,
  AUTH_TOKEN_NO_HEADER,
  AUTH_TOKEN_BAD_SCHEME,
  AUTH_TOKEN_LENGTH_MISMATCH,
  AUTH_TOKEN_CONTENT_MISMATCH
} AuthTokenResult;

static inline const char* authTokenResultName(AuthTokenResult result) {
  switch (result) {
    case AUTH_TOKEN_OK: return "ok";
    case AUTH_TOKEN_EMPTY_CONFIG: return "empty_config";
    case AUTH_TOKEN_NO_HEADER: return "no_header";
    case AUTH_TOKEN_BAD_SCHEME: return "bad_scheme";
    case AUTH_TOKEN_LENGTH_MISMATCH: return "length_mismatch";
    case AUTH_TOKEN_CONTENT_MISMATCH: return "content_mismatch";
    default: return "unknown";
  }
}

static inline int authAsciiSpace(char c) {
  return c == ' ' || c == '\t' || c == '\r' || c == '\n';
}

static inline AuthTokenResult authTokenCompare(const char* expected, size_t expectedLen,
                                               const char* provided, size_t providedLen) {
  if (expected == 0 || expectedLen == 0) {
    return AUTH_TOKEN_EMPTY_CONFIG;
  }
  if (provided == 0) {
    return AUTH_TOKEN_NO_HEADER;
  }

  const size_t n = providedLen > expectedLen ? providedLen : expectedLen;
  volatile unsigned char diff = (unsigned char)(providedLen ^ expectedLen);
  for (size_t i = 0; i < n; ++i) {
    const unsigned char p = (i < providedLen) ? (unsigned char)provided[i] : 0;
    const unsigned char e = (i < expectedLen) ? (unsigned char)expected[i] : 0;
    diff = (unsigned char)(diff | (p ^ e));
  }

  if (diff != 0) {
    return (providedLen != expectedLen) ? AUTH_TOKEN_LENGTH_MISMATCH : AUTH_TOKEN_CONTENT_MISMATCH;
  }
  return AUTH_TOKEN_OK;
}

static inline AuthTokenResult authBearerValueCheck(const char* headerValue, size_t headerLen,
                                                   const char* expected, size_t expectedLen,
                                                   int* outSchemeOk, size_t* outTokenLen) {
  if (outSchemeOk) *outSchemeOk = 0;
  if (outTokenLen) *outTokenLen = 0;
  if (expected == 0 || expectedLen == 0) {
    return AUTH_TOKEN_EMPTY_CONFIG;
  }
  if (headerValue == 0) {
    return AUTH_TOKEN_NO_HEADER;
  }

  size_t start = 0;
  while (start < headerLen && authAsciiSpace(headerValue[start])) {
    ++start;
  }

  const char scheme[] = "bearer";
  const size_t schemeLen = 6;
  if ((headerLen - start) < (schemeLen + 1)) {
    return AUTH_TOKEN_BAD_SCHEME;
  }
  for (size_t i = 0; i < schemeLen; ++i) {
    char c = headerValue[start + i];
    if (c >= 'A' && c <= 'Z') c = (char)(c - 'A' + 'a');
    if (c != scheme[i]) {
      return AUTH_TOKEN_BAD_SCHEME;
    }
  }

  size_t tokenStart = start + schemeLen;
  if (!authAsciiSpace(headerValue[tokenStart])) {
    return AUTH_TOKEN_BAD_SCHEME;
  }
  while (tokenStart < headerLen && authAsciiSpace(headerValue[tokenStart])) {
    ++tokenStart;
  }
  if (outSchemeOk) *outSchemeOk = 1;

  size_t tokenEnd = headerLen;
  while (tokenEnd > tokenStart && authAsciiSpace(headerValue[tokenEnd - 1])) {
    --tokenEnd;
  }

  const size_t tokenLen = tokenEnd - tokenStart;
  if (outTokenLen) *outTokenLen = tokenLen;
  return authTokenCompare(expected, expectedLen, headerValue + tokenStart, tokenLen);
}

#ifdef __cplusplus
}
#endif
