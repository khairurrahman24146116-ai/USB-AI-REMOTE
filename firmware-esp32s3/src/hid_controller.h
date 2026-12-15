// hid_controller.h - antarmuka USB HID (keyboard + mouse + consumer/media).
#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>

// Inisialisasi USB HID (USB-OTG/TinyUSB). true jika stack USB berhasil dimulai.
bool hidBegin();

// true jika HID sudah diinisialisasi.
bool hidReady();

// Eksekusi satu perintah JSON (cmd: key, combo, type, media, mouse_move,
// mouse_click, mouse_scroll). Mengisi `err` dengan kode error jika gagal.
// Tidak memblokir lama: lihat batas waktu di hid_controller.cpp.
bool hidExecute(const JsonObjectConst& cmd, String& err);
