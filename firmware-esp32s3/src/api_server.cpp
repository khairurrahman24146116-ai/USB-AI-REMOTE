// api_server.cpp - HTTP API (Bearer) + file statis LittleFS.
// STATUS: Langkah 3.3. Dikompilasi, belum diuji di board.
//
// Desain eksekusi HID:
// - Handler HTTP TIDAK memanggil hidExecute(). Body divalidasi, lalu disalin ke
//   HidJob dan dikirim ke antrean; task khusus (hidWorker) yang mengeksekusi.
// - Handler menunggu semaphore hasil maksimal HID_EXEC_TIMEOUT_MS. Ini sengaja
//   memblokir satu-satunya task AsyncTCP, sehingga hanya satu perintah HID
//   berjalan pada satu waktu dan urutan perintah terjaga.
// - Antrean 4 job memberi ruang untuk burst; tiap job dialokasikan di heap
//   (~2 KB) dan dibebaskan worker. Jika antrean penuh -> {"ok":false,"error":"busy"}.
// - Stack worker 8 KB: cukup untuk ArduinoJson (body <= 2 KB) + String error
//   + pemanggilan USB HID. Prioritas 2 (di atas idle, di bawah task USB/WiFi).
#include "api_server.h"
#include "config.h"
#include "device_settings.h"
#include "wifi_manager.h"
#include "hid_controller.h"
#include "auth_token.h"

#include <ArduinoJson.h>
#include <ESPAsyncWebServer.h>
#include <LittleFS.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <freertos/queue.h>
#include <freertos/semphr.h>
#include <cstdlib>
#include <cstring>
#include <cstdio>

#ifndef MAX_BODY_BYTES
#define MAX_BODY_BYTES 2048
#endif
#ifndef HID_EXEC_TIMEOUT_MS
#define HID_EXEC_TIMEOUT_MS 4000
#endif
#ifndef HID_QUEUE_LEN
#define HID_QUEUE_LEN 4
#endif
#ifndef HID_TASK_STACK
#define HID_TASK_STACK 8192
#endif
#ifndef HID_TASK_PRIORITY
#define HID_TASK_PRIORITY 2
#endif

namespace {

AsyncWebServer s_server(API_PORT);

// ---------- State body POST (satu per request, disimpan di _tempObject) ----------
struct BodyCtx {
  char data[MAX_BODY_BYTES + 1];
  size_t len;
  bool tooLarge;
  bool bad;
};

// ---------- Antrean/task eksekusi HID ----------
struct HidJob {
  uint32_t seq;
  size_t len;
  char payload[MAX_BODY_BYTES + 1];
};

struct ExecResult {
  uint32_t seq;
  bool ok;
  char error[128];
};

QueueHandle_t s_workQueue = nullptr;
SemaphoreHandle_t s_resultSem = nullptr;
bool s_hidWorkerOk = false;
uint32_t s_seq = 0;
ExecResult s_result = {0, false, {0}};
AsyncWebServerRequest* s_oomRequest = nullptr;

// ---------- Util respons ----------
void sendJson(AsyncWebServerRequest* request, int code, const String& body) {
  request->send(code, "application/json", body);
}

void sendError(AsyncWebServerRequest* request, int code, const char* error) {
  JsonDocument doc;
  doc["ok"] = false;
  doc["error"] = error;
  String out;
  serializeJson(doc, out);
  sendJson(request, code, out);
}

void sendUnauthorized(AsyncWebServerRequest* request) {
  AsyncWebServerResponse* response =
      request->beginResponse(401, "application/json", "{\"ok\":false,\"error\":\"unauthorized\"}");
  if (response) {
    response->addHeader("WWW-Authenticate", "Bearer");
  }
  request->send(response);
}

// ---------- Bearer token, perbandingan constant-time ----------
bool bearerAuthorized(AsyncWebServerRequest* request) {
  const String expectedToken = settingsApiToken();
  const char* expected = expectedToken.c_str();
  const size_t expectedLen = expectedToken.length();
  const AsyncWebHeader* header = request->getHeader("Authorization");
  const char* value = header ? header->value().c_str() : nullptr;
  const size_t valueLen = header ? header->value().length() : 0;

  int schemeOk = 0;
  size_t tokenLen = 0;
  const AuthTokenResult result =
      authBearerValueCheck(value, valueLen, expected, expectedLen, &schemeOk, &tokenLen);

  if (result != AUTH_TOKEN_OK) {
    Serial.printf(
        "[api] auth gagal: reason=%s scheme=%s header_len=%u token_len=%u expected_len=%u\n",
        authTokenResultName(result), schemeOk ? "ok" : "bad", static_cast<unsigned>(valueLen),
        static_cast<unsigned>(tokenLen), static_cast<unsigned>(expectedLen));
    return false;
  }
  return true;
}

// ---------- Handler body / final ----------
void freeBodyCtx(AsyncWebServerRequest* request) {
  if (request->_tempObject != nullptr) {
    free(request->_tempObject);
    request->_tempObject = nullptr;
  }
}

void handleExecuteBody(AsyncWebServerRequest* request, uint8_t* data, size_t len, size_t index,
                       size_t total) {
  BodyCtx* ctx = static_cast<BodyCtx*>(request->_tempObject);
  if (ctx == nullptr) {
    ctx = static_cast<BodyCtx*>(calloc(1, sizeof(BodyCtx)));
    if (ctx == nullptr) {
      s_oomRequest = request;
      request->onDisconnect([request]() {
        if (s_oomRequest == request) {
          s_oomRequest = nullptr;
        }
      });
      return;
    }
    if (s_oomRequest == request) {
      s_oomRequest = nullptr;  // alokasi berhasil pada percobaan ulang
    }
    request->_tempObject = ctx;
  }

  if (ctx->tooLarge || ctx->bad) {
    return;
  }

  if (total > MAX_BODY_BYTES || index > MAX_BODY_BYTES ||
      len > MAX_BODY_BYTES - index) {
    ctx->tooLarge = true;
    return;
  }

  if (index != ctx->len) {
    ctx->bad = true;
    return;
  }

  if (len > 0) {
    memcpy(ctx->data + index, data, len);
  }
  ctx->len = index + len;
  ctx->data[ctx->len] = '\0';
}

const char kSetupHtml[] PROGMEM = R"rawliteral(<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Setup USB AI Remote</title>
<style>
:root{color-scheme:dark;font-family:system-ui,"Segoe UI",Arial,sans-serif}
body{margin:0;background:#0f172a;color:#e2e8f0;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{width:min(92vw,560px);background:#111c33;border:1px solid #263b5e;border-radius:16px;padding:24px}
h1{font-size:1.35rem;margin:0 0 6px}
p{color:#94a3b8;line-height:1.5;margin:8px 0}
label{display:block;margin-top:14px;font-weight:600}
input{width:100%;box-sizing:border-box;margin-top:6px;padding:10px 12px;border-radius:8px;border:1px solid #334a70;background:#0b1424;color:#e2e8f0}
button{width:100%;margin-top:18px;padding:12px;border:0;border-radius:8px;background:#2563eb;color:#fff;font-weight:700;font-size:1rem}
button:disabled{opacity:.6}
pre{white-space:pre-wrap;background:#0b1424;border:1px solid #334a70;border-radius:8px;padding:12px;margin-top:14px}
.small{font-size:.85rem}
</style>
</head>
<body><main>
<h1>Setup USB AI Remote</h1>
<p>Hubungkan HP/laptop ke Wi-Fi <b>USB-AI-REMOTE</b>, lalu isi hotspot yang ingin dipakai ESP32. Setelah simpan, perangkat restart dan mencoba terhubung.</p>
<p class="small">Jika ESP32 sedang terhubung ke hotspot lain, matikan hotspot itu sebentar atau gunakan tombol Ganti Wi-Fi di UI agar ESP32 masuk mode AP.</p>
<label>Nama Wi-Fi / hotspot</label>
<input id="ssid" maxlength="32" autocomplete="off" placeholder="SSID hotspot">
<label>Password Wi-Fi</label>
<input id="password" type="password" maxlength="63" autocomplete="new-password" placeholder="minimal 8 karakter">
<label>Token API (opsional)</label>
<input id="token" maxlength="64" autocomplete="off" placeholder="isi untuk mengganti token">
<button id="save">Simpan &amp; restart</button>
<pre id="result" hidden></pre>
<script>
const byId = (id) => document.getElementById(id);
byId('save').addEventListener('click', async () => {
  const payload = {
    ssid: byId('ssid').value.trim(),
    password: byId('password').value,
    token: byId('token').value.trim(),
  };
  byId('save').disabled = true;
  byId('result').hidden = false;
  byId('result').textContent = 'Menyimpan...';
  try {
    const res = await fetch('/api/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'Gagal menyimpan');
    let text = 'Tersimpan. Perangkat restart dan mencoba terhubung ke Wi-Fi.';
    if (data.token) text += '\n\nToken API baru (salin ke pengaturan UI):\n' + data.token;
    byId('result').textContent = text;
  } catch (error) {
    byId('result').textContent = 'Gagal: ' + error.message;
    byId('save').disabled = false;
  }
});
</script>
</main></body></html>)rawliteral";

void handleSetupPage(AsyncWebServerRequest* request) {
  AsyncWebServerResponse* response =
      request->beginResponse(200, "text/html; charset=utf-8", String(kSetupHtml));
  if (response) {
    response->addHeader("Cache-Control", "no-store");
    request->send(response);
  }
}

void restartAfterSetup(void* /*arg*/) {
  vTaskDelay(pdMS_TO_TICKS(900));
  ESP.restart();
  vTaskDelete(nullptr);
}

void handleSetup(AsyncWebServerRequest* request) {
  if (!wifiApActive()) {
    if (s_oomRequest == request) {
      s_oomRequest = nullptr;
    }
    freeBodyCtx(request);
    sendError(request, 403, "setup_only_in_ap");
    return;
  }

  if (s_oomRequest == request) {
    s_oomRequest = nullptr;
    freeBodyCtx(request);
    sendError(request, 500, "internal");
    return;
  }

  BodyCtx* ctx = static_cast<BodyCtx*>(request->_tempObject);
  if (ctx == nullptr) {
    sendError(request, 400, "invalid_json");
    return;
  }
  if (ctx->tooLarge) {
    freeBodyCtx(request);
    sendError(request, 413, "payload_too_large");
    return;
  }
  if (ctx->bad) {
    freeBodyCtx(request);
    sendError(request, 400, "invalid_json");
    return;
  }

  JsonDocument doc;
  DeserializationError err =
      deserializeJson(doc, static_cast<const char*>(ctx->data), ctx->len);
  freeBodyCtx(request);
  if (err || !doc.is<JsonObjectConst>()) {
    sendError(request, 400, "invalid_json");
    return;
  }

  const String ssid = String(doc["ssid"] | "");
  const String password = String(doc["password"] | "");
  const String token = String(doc["token"] | "");

  if (ssid.length() == 0 || ssid.length() > 32) {
    sendError(request, 400, "invalid_ssid");
    return;
  }
  if (password.length() < 8 || password.length() > 63) {
    sendError(request, 400, "invalid_password");
    return;
  }
  if (token.length() > 0 && (token.length() < 8 || token.length() > 64)) {
    sendError(request, 400, "invalid_token");
    return;
  }

  if (!settingsSaveWifi(ssid, password)) {
    sendError(request, 500, "storage_error");
    return;
  }

  String generatedToken;
  if (token.length() > 0) {
    if (!settingsSaveApiToken(token)) {
      sendError(request, 500, "storage_error");
      return;
    }
  } else if (settingsApiToken().length() == 0) {
    generatedToken = settingsGenerateApiToken();
    if (generatedToken.length() == 0) {
      sendError(request, 500, "storage_error");
      return;
    }
  }

  JsonDocument response;
  response["ok"] = true;
  response["restart"] = true;
  if (generatedToken.length() > 0) {
    response["token"] = generatedToken;
  }
  String out;
  serializeJson(response, out);
  sendJson(request, 200, out);

  if (xTaskCreate(restartAfterSetup, "setup_restart", 2048, nullptr, 1, nullptr) != pdPASS) {
    Serial.println("[api] PERINGATAN: task restart setup gagal dibuat");
  }
}

void handleWifiReset(AsyncWebServerRequest* request) {
  if (!bearerAuthorized(request)) {
    sendUnauthorized(request);
    return;
  }

  if (!settingsSetForceAp()) {
    sendError(request, 500, "storage_error");
    return;
  }

  JsonDocument response;
  response["ok"] = true;
  response["restart"] = true;
  String out;
  serializeJson(response, out);
  sendJson(request, 200, out);

  if (xTaskCreate(restartAfterSetup, "wifi_reset", 2048, nullptr, 1, nullptr) != pdPASS) {
    Serial.println("[api] PERINGATAN: task restart wifi reset gagal dibuat");
  }
}

void handleStatus(AsyncWebServerRequest* request) {
  if (!bearerAuthorized(request)) {
    sendUnauthorized(request);
    return;
  }

  JsonDocument doc;
  doc["ok"] = true;
  doc["mode"] = wifiModeName();
  doc["ip"] = wifiIp();
  doc["hid"] = hidReady();

  String out;
  serializeJson(doc, out);
  sendJson(request, 200, out);
}

void handleExecute(AsyncWebServerRequest* request) {
  // Autentikasi diperiksa lebih dulu agar token kosong/salah SELALU 401,
  // termasuk untuk body kosong atau body rusak.
  if (!bearerAuthorized(request)) {
    if (s_oomRequest == request) {
      s_oomRequest = nullptr;
    }
    freeBodyCtx(request);
    sendUnauthorized(request);
    return;
  }

  if (s_oomRequest == request) {
    s_oomRequest = nullptr;
    freeBodyCtx(request);
    sendError(request, 500, "internal");
    return;
  }

  BodyCtx* ctx = static_cast<BodyCtx*>(request->_tempObject);
  if (ctx == nullptr) {
    sendError(request, 400, "invalid_json");
    return;
  }
  if (ctx->tooLarge) {
    freeBodyCtx(request);
    sendError(request, 413, "payload_too_large");
    return;
  }
  if (ctx->bad) {
    freeBodyCtx(request);
    sendError(request, 400, "invalid_json");
    return;
  }

  if (!s_hidWorkerOk) {
    freeBodyCtx(request);
    sendError(request, 500, "hid_unavailable");
    return;
  }

  // const char* memaksa ArduinoJson menyalin input (bukan in-situ), sehingga
  // buffer body di _tempObject tetap utuh untuk disalin ke HidJob.
  JsonDocument doc;
  DeserializationError err =
      deserializeJson(doc, static_cast<const char*>(ctx->data), ctx->len);
  if (err || !doc.is<JsonObjectConst>()) {
    freeBodyCtx(request);
    sendError(request, 400, "invalid_json");
    return;
  }

  const JsonObjectConst command = doc.as<JsonObjectConst>();
  if (!command["cmd"].is<const char*>()) {
    freeBodyCtx(request);
    sendError(request, 400, "invalid_cmd");
    return;
  }

  HidJob* job = static_cast<HidJob*>(malloc(sizeof(HidJob)));
  if (job == nullptr) {
    freeBodyCtx(request);
    sendError(request, 500, "internal");
    return;
  }
  job->len = ctx->len;
  memcpy(job->payload, ctx->data, ctx->len);
  job->payload[ctx->len] = '\0';
  job->seq = ++s_seq;
  const uint32_t mySeq = job->seq;
  freeBodyCtx(request);

  // Buang hasil lama yang belum sempat diambil (mis. handler sebelumnya timeout).
  while (xSemaphoreTake(s_resultSem, 0) == pdTRUE) {
  }

  if (xQueueSend(s_workQueue, &job, 0) != pdTRUE) {
    free(job);
    sendError(request, 200, "busy");
    return;
  }

  bool got = false;
  const uint32_t deadline = millis() + HID_EXEC_TIMEOUT_MS;
  for (;;) {
    const int32_t remaining = static_cast<int32_t>(deadline - millis());
    if (remaining <= 0) {
      break;
    }
    TickType_t ticks = pdMS_TO_TICKS(static_cast<uint32_t>(remaining));
    if (ticks == 0) {
      ticks = 1;
    }
    if (xSemaphoreTake(s_resultSem, ticks) != pdTRUE) {
      break;
    }
    if (s_result.seq == mySeq) {
      got = true;
      break;
    }
  }

  JsonDocument response;
  if (!got) {
    response["ok"] = false;
    response["error"] = "timeout";
  } else {
    response["ok"] = s_result.ok;
    if (!s_result.ok) {
      response["error"] = s_result.error;
    }
  }

  String out;
  serializeJson(response, out);
  sendJson(request, 200, out);
}

void handleOptions(AsyncWebServerRequest* request) {
  request->send(204);
}

// ---------- File statis LittleFS (tanpa daftar direktori, tanpa secrets) ----------
const char* mimeFor(const String& path) {
  const int dot = path.lastIndexOf('.');
  String ext = (dot >= 0) ? path.substring(dot + 1) : String();
  ext.toLowerCase();

  if (ext == "html") return "text/html; charset=utf-8";
  if (ext == "css") return "text/css; charset=utf-8";
  if (ext == "js") return "application/javascript; charset=utf-8";
  if (ext == "json" || ext == "map") return "application/json";
  if (ext == "png") return "image/png";
  if (ext == "jpg" || ext == "jpeg") return "image/jpeg";
  if (ext == "svg") return "image/svg+xml";
  if (ext == "ico") return "image/x-icon";
  if (ext == "webp") return "image/webp";
  if (ext == "woff") return "font/woff";
  if (ext == "woff2") return "font/woff2";
  if (ext == "ttf") return "font/ttf";
  return "application/octet-stream";
}

bool safeStaticPath(const String& url, String& out) {
  if (url.length() == 0 || url.length() > 200 || url[0] != '/') {
    return false;
  }

  String path = url;
  const int query = path.indexOf('?');
  if (query >= 0) {
    path = path.substring(0, query);
  }
  if (path == "/") {
    path = "/index.html";
  }

  if (path.indexOf("..") >= 0 || path.indexOf('\\') >= 0 || path.indexOf("//") >= 0) {
    return false;
  }

  // Hanya karakter path yang aman (URL sudah di-decode oleh library).
  for (size_t i = 0; i < path.length(); ++i) {
    const char c = path[i];
    if (c < 0x20 || c == 0x7f) {
      return false;
    }
    const bool allowed = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
                         (c >= '0' && c <= '9') || c == '/' || c == '.' || c == '-' ||
                         c == '_';
    if (!allowed) {
      return false;
    }
  }

  // Jangan pernah melayani nama yang mengandung "secret" atau ".env".
  String lower = path;
  lower.toLowerCase();
  if (lower.indexOf("secret") >= 0 || lower.indexOf(".env") >= 0) {
    return false;
  }

  // Segmen tersembunyi (dotfile) ditolak.
  int seg = 1;
  while (seg < static_cast<int>(path.length())) {
    int slash = path.indexOf('/', seg);
    if (slash < 0) {
      slash = path.length();
    }
    if (slash > seg && path[seg] == '.') {
      return false;
    }
    seg = slash + 1;
  }

  if (path == "/index.html" || path == "/favicon.ico") {
    out = path;
    return true;
  }

  if (!path.startsWith("/assets/")) {
    return false;
  }

  const int dot = path.lastIndexOf('.');
  if (dot < 0) {
    return false;
  }
  String ext = path.substring(dot + 1);
  ext.toLowerCase();

  static const char* const kAllowed[] = {"html", "css", "js",  "png",  "jpg",
                                         "jpeg", "svg", "ico", "webp", "woff",
                                         "woff2", "ttf", "map"};
  for (size_t i = 0; i < sizeof(kAllowed) / sizeof(kAllowed[0]); ++i) {
    if (ext == kAllowed[i]) {
      out = path;
      return true;
    }
  }
  return false;
}

void handleStatic(AsyncWebServerRequest* request) {
  if (request->method() != HTTP_GET) {
    sendError(request, 404, "not_found");
    return;
  }

  String path;
  if (!safeStaticPath(request->url(), path)) {
    if (request->url().startsWith("/api/")) {
      sendError(request, 404, "not_found");
    } else {
      request->send(404, "text/plain", "Not found");
    }
    return;
  }

  File file = LittleFS.open(path, "r");
  if (!file || file.isDirectory()) {
    if (file) {
      file.close();
    }
    if (request->url().startsWith("/api/")) {
      sendError(request, 404, "not_found");
    } else {
      request->send(404, "text/plain", "Not found");
    }
    return;
  }
  file.close();

  request->send(LittleFS, path, mimeFor(path));
}

// ---------- Worker HID ----------
void hidWorker(void* /*arg*/) {
  for (;;) {
    HidJob* job = nullptr;
    if (xQueueReceive(s_workQueue, &job, portMAX_DELAY) != pdTRUE || job == nullptr) {
      continue;
    }

    String error;
    bool ok = false;

    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, job->payload, job->len);
    if (err) {
      error = "invalid_json";
    } else if (!doc.is<JsonObjectConst>()) {
      error = "invalid_cmd";
    } else {
      ok = hidExecute(doc.as<JsonObjectConst>(), error);
      if (ok && error.length() > 0) {
        ok = false;
      }
    }

    s_result.seq = job->seq;
    s_result.ok = ok;
    if (ok) {
      s_result.error[0] = '\0';
    } else {
      snprintf(s_result.error, sizeof(s_result.error), "%s",
               error.length() > 0 ? error.c_str() : "exec_failed");
    }

    free(job);
    xSemaphoreGive(s_resultSem);
  }
}

}  // namespace

bool apiBegin() {
  // CORS + preflight (dapat dimatikan lewat ENABLE_CORS di config.h).
#if ENABLE_CORS
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Origin", "*");
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Headers",
                                       "Authorization, Content-Type");
  DefaultHeaders::Instance().addHeader("Access-Control-Max-Age", "86400");
#endif

  const bool fsOk = LittleFS.begin(true);
  if (fsOk) {
    Serial.printf("[api] LittleFS mount OK (%u/%u byte terpakai)\n",
                  (unsigned)LittleFS.usedBytes(), (unsigned)LittleFS.totalBytes());
  } else {
    Serial.println("[api] PERINGATAN: LittleFS gagal di-mount; UI statis 404");
  }

  s_workQueue = xQueueCreate(HID_QUEUE_LEN, sizeof(HidJob*));
  s_resultSem = xSemaphoreCreateBinary();
  if (s_workQueue != nullptr && s_resultSem != nullptr) {
    s_hidWorkerOk = (xTaskCreate(hidWorker, "hid_exec", HID_TASK_STACK, nullptr,
                                 HID_TASK_PRIORITY, nullptr) == pdPASS);
  }
  if (!s_hidWorkerOk) {
    Serial.println("[api] PERINGATAN: task HID gagal dibuat; /api/execute 500");
  }

  s_server.on(API_PATH_STATUS, HTTP_GET, handleStatus);
  s_server.on(API_PATH_EXECUTE, HTTP_POST, handleExecute, nullptr, handleExecuteBody);
  s_server.on(API_PATH_SETUP_PAGE, HTTP_GET, handleSetupPage);
  s_server.on(API_PATH_SETUP, HTTP_POST, handleSetup, nullptr, handleExecuteBody);
  s_server.on(API_PATH_WIFI_RESET, HTTP_POST, handleWifiReset);
#if ENABLE_CORS
  s_server.on(API_PATH_STATUS, HTTP_OPTIONS, handleOptions);
  s_server.on(API_PATH_EXECUTE, HTTP_OPTIONS, handleOptions);
  s_server.on(API_PATH_SETUP, HTTP_OPTIONS, handleOptions);
  s_server.on(API_PATH_WIFI_RESET, HTTP_OPTIONS, handleOptions);
#endif
  s_server.onNotFound(handleStatic);
  s_server.begin();

  Serial.printf("[api] HTTP aktif di port %d\n", API_PORT);
#if ENABLE_CORS
  Serial.println("[api] CORS aktif (Access-Control-Allow-Origin: *)");
#endif
  const String apiToken = settingsApiToken();
  Serial.printf("[api] API_TOKEN length (runtime): %u\n",
                static_cast<unsigned>(apiToken.length()));
  if (apiToken.length() == 0) {
    Serial.println("[api] PERINGATAN: API_TOKEN kosong; semua /api/* akan 401");
    Serial.println("[api] Buka AP dan /setup untuk mengisi token");
  } else {
    Serial.println("[api] Bearer token aktif");
  }

  return s_hidWorkerOk;
}



