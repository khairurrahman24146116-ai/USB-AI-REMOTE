// hid_controller.cpp - USB HID keyboard/mouse/consumer untuk ESP32-S3 (core 3.x).
// STATUS: Langkah 3.2. Dikompilasi; perilaku HID belum diuji di board (butuh flash).
//
// Batas waktu (worst-case; SendReport internal punya timeout 100 ms per report):
//   key          2 report  + tahan 20 ms     <= ~220 ms
//   combo        <=6 tombol (12 report) + 40 ms <= ~1.24 s
//   media        2 report  + tahan 20 ms     <= ~220 ms
//   mouse_move   1 report                    <= ~100 ms
//   mouse_click  2 report  + tahan 20 ms     <= ~220 ms
//   mouse_scroll 1 report                    <= ~100 ms
//   type         budget keras 2500 ms; normal 256 char ~0.5-1 s, abort jika lewat
// Selain itu hidExecute menunggu mutex maksimal 100 ms lalu mengembalikan "busy".
// Tidak ada delay panjang yang tidak dibatasi.
#include "hid_controller.h"
#include "config.h"

#include <USB.h>
#include <USBHIDKeyboard.h>
#include <USBHIDMouse.h>
#include <USBHIDConsumerControl.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <cstring>

namespace {

constexpr uint32_t KEY_HOLD_MS      = 20;    // tahan tombol sebelum release
constexpr uint32_t COMBO_HOLD_MS    = 40;    // tahan seluruh combo
constexpr uint32_t TYPE_CHAR_GAP_MS = 2;     // jeda antar karakter saat type
constexpr uint32_t TYPE_BUDGET_MS   = 2500;  // batas keras total waktu type
constexpr uint32_t MUTEX_WAIT_MS    = 100;   // batas tunggu agar tidak memblokir HTTP
constexpr size_t   MAX_COMBO_KEYS   = 6;     // slot key report HID = 6

USBHIDKeyboard s_kbd;
USBHIDMouse s_mouse;
USBHIDConsumerControl s_consumer;
SemaphoreHandle_t s_mutex = nullptr;
bool s_ready = false;

struct KeyName {
  const char* name;
  uint8_t code;
};

// Whitelist nama tombol: modifier, editing/navigasi, panah, F1-F12.
// Huruf A-Z dan angka 0-9 ditangani terpisah (case-insensitive).
const KeyName KEY_MAP[] = {
    {"GUI", KEY_LEFT_GUI},   {"CTRL", KEY_LEFT_CTRL}, {"ALT", KEY_LEFT_ALT},
    {"SHIFT", KEY_LEFT_SHIFT}, {"ENTER", KEY_RETURN}, {"ESC", KEY_ESC},
    {"TAB", KEY_TAB},         {"BACKSPACE", KEY_BACKSPACE},
    {"SPACE", KEY_SPACE},     {"DELETE", KEY_DELETE},   {"HOME", KEY_HOME},
    {"END", KEY_END},         {"PAGE_UP", KEY_PAGE_UP}, {"PAGE_DOWN", KEY_PAGE_DOWN},
    {"UP", KEY_UP_ARROW},     {"DOWN", KEY_DOWN_ARROW}, {"LEFT", KEY_LEFT_ARROW},
    {"RIGHT", KEY_RIGHT_ARROW}, {"F1", KEY_F1}, {"F2", KEY_F2},
    {"F3", KEY_F3},           {"F4", KEY_F4},          {"F5", KEY_F5},
    {"F6", KEY_F6},           {"F7", KEY_F7},          {"F8", KEY_F8},
    {"F9", KEY_F9},           {"F10", KEY_F10},        {"F11", KEY_F11},
    {"F12", KEY_F12},
};

struct MediaName {
  const char* name;
  uint16_t code;
};

const MediaName MEDIA_MAP[] = {
    {"PLAY_PAUSE", CONSUMER_CONTROL_PLAY_PAUSE},
    {"MUTE", CONSUMER_CONTROL_MUTE},
    {"VOL_UP", CONSUMER_CONTROL_VOLUME_INCREMENT},
    {"VOL_DOWN", CONSUMER_CONTROL_VOLUME_DECREMENT},
    {"NEXT", CONSUMER_CONTROL_SCAN_NEXT},
    {"PREV", CONSUMER_CONTROL_SCAN_PREVIOUS},
};

bool lookupKey(const char* raw, uint8_t& code) {
  if (raw == nullptr) {
    return false;
  }
  String name(raw);
  name.trim();
  if (name.length() == 0) {
    return false;
  }
  name.toUpperCase();

  if (name.length() == 1) {
    const char c = name[0];
    if (c >= 'A' && c <= 'Z') {
      code = static_cast<uint8_t>(c - 'A' + 'a');  // ASCII huruf kecil
      return true;
    }
    if (c >= '0' && c <= '9') {
      code = static_cast<uint8_t>(c);
      return true;
    }
  }

  for (size_t i = 0; i < sizeof(KEY_MAP) / sizeof(KEY_MAP[0]); i++) {
    if (name == KEY_MAP[i].name) {
      code = KEY_MAP[i].code;
      return true;
    }
  }
  return false;
}

bool lookupMedia(const char* raw, uint16_t& code) {
  if (raw == nullptr) {
    return false;
  }
  String name(raw);
  name.trim();
  name.toUpperCase();
  for (size_t i = 0; i < sizeof(MEDIA_MAP) / sizeof(MEDIA_MAP[0]); i++) {
    if (name == MEDIA_MAP[i].name) {
      code = MEDIA_MAP[i].code;
      return true;
    }
  }
  return false;
}

void releaseEverything() {
  s_kbd.releaseAll();
  s_consumer.release();
  s_mouse.release(MOUSE_ALL);
}

bool tapKey(uint8_t code) {
  if (!s_kbd.press(code)) {
    s_kbd.releaseAll();
    return false;
  }
  delay(KEY_HOLD_MS);
  s_kbd.release(code);
  s_kbd.releaseAll();
  return true;
}

bool execKey(const JsonObjectConst& cmd, String& err) {
  if (!cmd["key"].is<const char*>()) {
    err = "invalid_key";
    return false;
  }
  const char* name = cmd["key"].as<const char*>();
  uint8_t code = 0;
  if (!lookupKey(name, code)) {
    err = "invalid_key:";
    err += name;
    return false;
  }
  if (!tapKey(code)) {
    err = "key_send_failed";
    return false;
  }
  return true;
}

bool execCombo(const JsonObjectConst& cmd, String& err) {
  JsonVariantConst keysVar = cmd["keys"];
  if (!keysVar.is<JsonArrayConst>()) {
    err = "invalid_keys";
    return false;
  }
  JsonArrayConst keys = keysVar.as<JsonArrayConst>();
  const size_t count = keys.size();
  if (count == 0) {
    err = "empty_combo";
    return false;
  }
  if (count > MAX_COMBO_KEYS) {
    err = "too_many_keys";
    return false;
  }

  // Validasi SELURUH tombol sebelum menekan satu pun.
  uint8_t codes[MAX_COMBO_KEYS] = {0};
  size_t i = 0;
  for (JsonVariantConst item : keys) {
    if (!item.is<const char*>()) {
      err = "invalid_key_type";
      return false;
    }
    const char* name = item.as<const char*>();
    if (!lookupKey(name, codes[i])) {
      err = "invalid_key:";
      err += name;
      return false;
    }
    i++;
  }

  for (size_t j = 0; j < count; j++) {
    if (!s_kbd.press(codes[j])) {
      // Lepas yang sudah ditekan, lalu bersihkan seluruh report.
      for (size_t k = 0; k < j; k++) {
        s_kbd.release(codes[k]);
      }
      s_kbd.releaseAll();
      err = "key_press_failed";
      return false;
    }
  }

  delay(COMBO_HOLD_MS);
  for (size_t j = count; j > 0; j--) {
    s_kbd.release(codes[j - 1]);  // lepas urutan terbalik
  }
  s_kbd.releaseAll();  // jaring pengaman: key slot + modifier bit = 0
  return true;
}

bool isTypeableChar(char c) {
  const unsigned char u = static_cast<unsigned char>(c);
  return (u >= 0x20 && u <= 0x7E) || c == '\n' || c == '\r' || c == '\t';
}

bool execType(const JsonObjectConst& cmd, String& err) {
  if (!cmd["text"].is<const char*>()) {
    err = "invalid_text";
    return false;
  }
  const char* text = cmd["text"].as<const char*>();
  const size_t len = strlen(text);
  if (len == 0) {
    err = "empty_text";
    return false;
  }
  if (len > MAX_TYPE_CHARS) {
    err = "text_too_long";
    return false;
  }
  for (size_t i = 0; i < len; i++) {
    if (!isTypeableChar(text[i])) {
      err = "text_non_ascii";  // hanya ASCII printable + newline/tab
      return false;
    }
  }

  const unsigned long start = millis();
  for (size_t i = 0; i < len; i++) {
    if (millis() - start > TYPE_BUDGET_MS) {
      s_kbd.releaseAll();
      err = "type_timeout";
      return false;
    }
    const char c = text[i];
    if (c == '\r') {
      continue;  // hindari Enter ganda pada \r\n
    }
    if (c == '\n') {
      if (!tapKey(KEY_RETURN)) {
        err = "key_send_failed";
        return false;
      }
    } else if (c == '\t') {
      if (!tapKey(KEY_TAB)) {
        err = "key_send_failed";
        return false;
      }
    } else {
      if (!s_kbd.write(static_cast<uint8_t>(c))) {
        s_kbd.releaseAll();
        err = "key_send_failed";
        return false;
      }
      delay(TYPE_CHAR_GAP_MS);
    }
  }
  s_kbd.releaseAll();
  return true;
}

bool execMedia(const JsonObjectConst& cmd, String& err) {
  if (!cmd["key"].is<const char*>()) {
    err = "invalid_media";
    return false;
  }
  const char* name = cmd["key"].as<const char*>();
  uint16_t code = 0;
  if (!lookupMedia(name, code)) {
    err = "invalid_media:";
    err += name;
    return false;
  }
  const bool pressed = s_consumer.press(code);
  delay(KEY_HOLD_MS);
  s_consumer.release();
  if (!pressed) {
    err = "media_send_failed";
    return false;
  }
  return true;
}

bool execMouseMove(const JsonObjectConst& cmd, String& err) {
  if (!cmd["dx"].is<int>() || !cmd["dy"].is<int>()) {
    err = "invalid_mouse_move";
    return false;
  }
  const int dx = cmd["dx"].as<int>();
  const int dy = cmd["dy"].as<int>();
  if (dx < -127 || dx > 127) {
    err = "dx_out_of_range";
    return false;
  }
  if (dy < -127 || dy > 127) {
    err = "dy_out_of_range";
    return false;
  }
  s_mouse.move(static_cast<int8_t>(dx), static_cast<int8_t>(dy));
  return true;
}

bool execMouseClick(const JsonObjectConst& cmd, String& err) {
  if (!cmd["button"].is<const char*>()) {
    err = "invalid_button";
    return false;
  }
  String button(cmd["button"].as<const char*>());
  button.toLowerCase();

  uint8_t mask = 0;
  if (button == "left") {
    mask = MOUSE_LEFT;
  } else if (button == "right") {
    mask = MOUSE_RIGHT;
  } else if (button == "middle") {
    mask = MOUSE_MIDDLE;
  } else {
    err = "invalid_button:";
    err += button;
    return false;
  }

  s_mouse.press(mask);
  delay(KEY_HOLD_MS);
  s_mouse.release(mask);
  s_mouse.release(MOUSE_ALL);  // jaring pengaman
  return true;
}

bool execMouseScroll(const JsonObjectConst& cmd, String& err) {
  if (!cmd["amount"].is<int>()) {
    err = "invalid_amount";
    return false;
  }
  const int amount = cmd["amount"].as<int>();
  if (amount < -127 || amount > 127) {
    err = "amount_out_of_range";
    return false;
  }
  s_mouse.move(0, 0, static_cast<int8_t>(amount));
  return true;
}

}  // namespace

bool hidBegin() {
  if (!s_mutex) {
    s_mutex = xSemaphoreCreateMutex();
  }
  if (!s_mutex) {
    s_ready = false;
    return false;
  }

  s_kbd.begin();
  s_mouse.begin();
  s_consumer.begin();
  // CDC_ON_BOOT=0: USB.begin() hanya mengaktifkan HID, bukan CDC serial.
  s_ready = USB.begin();
  return s_ready;
}

bool hidReady() {
  return s_ready;
}

bool hidExecute(const JsonObjectConst& cmd, String& err) {
  err = "";
  if (!s_ready || s_mutex == nullptr) {
    err = "hid_not_ready";
    return false;
  }
  if (!cmd["cmd"].is<const char*>()) {
    err = "missing_cmd";
    return false;
  }
  const String name = cmd["cmd"].as<const char*>();

  if (xSemaphoreTake(s_mutex, pdMS_TO_TICKS(MUTEX_WAIT_MS)) != pdTRUE) {
    err = "busy";
    return false;
  }

  bool ok = false;
  if (name == "key") {
    ok = execKey(cmd, err);
  } else if (name == "combo") {
    ok = execCombo(cmd, err);
  } else if (name == "type") {
    ok = execType(cmd, err);
  } else if (name == "media") {
    ok = execMedia(cmd, err);
  } else if (name == "mouse_move") {
    ok = execMouseMove(cmd, err);
  } else if (name == "mouse_click") {
    ok = execMouseClick(cmd, err);
  } else if (name == "mouse_scroll") {
    ok = execMouseScroll(cmd, err);
  } else {
    err = "unknown_cmd:";
    err += name;
    ok = false;
  }

  if (!ok) {
    releaseEverything();  // jangan pernah meninggalkan tombol/klik tertahan
  }

  xSemaphoreGive(s_mutex);
  return ok;
}
