#include <cstdio>
#include <cstring>

#include "../../firmware-esp32s3/src/auth_token.h"

static int g_failures = 0;

static void expect(AuthTokenResult got, AuthTokenResult want, const char* name) {
  if (got != want) {
    std::fprintf(stderr, "FAIL %s: got=%s want=%s\n", name, authTokenResultName(got),
                 authTokenResultName(want));
    ++g_failures;
  }
}

static void checkBearer(const char* header, const char* expected, AuthTokenResult want,
                        const char* name) {
  int scheme = 0;
  size_t tokenLen = 0;
  const size_t headerLen = header ? std::strlen(header) : 0;
  const AuthTokenResult got = authBearerValueCheck(header, headerLen, expected,
                                                   expected ? std::strlen(expected) : 0,
                                                   &scheme, &tokenLen);
  expect(got, want, name);
}

int main() {
  const char* expected = "0123456789abcdef0123456789abcdef";
  const char* other = "0123456789abcdef0123456789abcdeF";

  checkBearer("Bearer 0123456789abcdef0123456789abcdef", expected, AUTH_TOKEN_OK, "exact");
  checkBearer("bearer 0123456789abcdef0123456789abcdef", expected, AUTH_TOKEN_OK, "lower-scheme");
  checkBearer("BEARER 0123456789abcdef0123456789abcdef", expected, AUTH_TOKEN_OK, "upper-scheme");
  checkBearer("  Bearer 0123456789abcdef0123456789abcdef  ", expected, AUTH_TOKEN_OK, "outer-trim");
  checkBearer("Bearer    0123456789abcdef0123456789abcdef", expected, AUTH_TOKEN_OK, "multi-space");

  checkBearer("Bearer short", expected, AUTH_TOKEN_LENGTH_MISMATCH, "short-token");
  checkBearer("Bearer 0123456789abcdef0123456789abcdefEXTRA", expected,
              AUTH_TOKEN_LENGTH_MISMATCH, "long-token");
  checkBearer("Bearer 0123456789abcdef0123456789abcdeF", expected, AUTH_TOKEN_CONTENT_MISMATCH,
              "same-len-wrong");

  checkBearer("Basic 0123456789abcdef0123456789abcdef", expected, AUTH_TOKEN_BAD_SCHEME,
              "basic-scheme");
  checkBearer("Bearer", expected, AUTH_TOKEN_BAD_SCHEME, "no-space");
  checkBearer("Bearer ", expected, AUTH_TOKEN_LENGTH_MISMATCH, "empty-token");
  checkBearer("", expected, AUTH_TOKEN_BAD_SCHEME, "empty-header");
  checkBearer(nullptr, expected, AUTH_TOKEN_NO_HEADER, "null-header");

  checkBearer("Bearer 0123456789abcdef0123456789abcdef", "", AUTH_TOKEN_EMPTY_CONFIG,
              "empty-config");
  checkBearer("Bearer 0123456789abcdef0123456789abcdef", nullptr, AUTH_TOKEN_EMPTY_CONFIG,
              "null-config");

  if (g_failures != 0) {
    std::fprintf(stderr, "%d test(s) failed\n", g_failures);
    return 1;
  }
  std::puts("auth_token host tests: 15 passed");
  return 0;
}

