# Panduan UI Web

Status: Langkah 3.5. UI berjalan lokal di browser dan lolos test Playwright
dengan mock server. UI belum diuji dari LittleFS ESP32 dan belum diuji di
ponsel nyata.

## File

| File | Tanggung jawab |
|---|---|
| `firmware-esp32s3/data/index.html` | markup, tab, modal, sprite ikon inline |
| `data/assets/css/tailwind.css` | hasil Tailwind CLI, lokal tanpa CDN |
| `data/assets/css/app.css` | glass, glow, touchpad, animasi, scrollbar |
| `data/assets/js/settings.js` | localStorage, normalisasi URL/IP, migrasi |
| `data/assets/js/api.js` | fetch + timeout + pemetaan error |
| `data/assets/js/ui.js` | toast, status pill, chat, macro, modal, tab |
| `data/assets/js/macros.js` | daftar macro + retry `busy` sekali |
| `data/assets/js/touchpad.js` | pointer, akumulasi delta, antrean satu request |
| `data/assets/js/app.js` | inisialisasi dan penghubung event |
| `tools/build-icons.js` | salin ikon Lucide lokal ke sprite inline |
| `tools/tailwind.config.js`, `tools/tailwind.input.css` | konfigurasi build CSS |
| `test/mock-server.js`, `test/ui.test.js` | mock ESP32/bridge + test browser |

Tidak ada Tailwind/Lucide dari CDN. Semua aset dilayani dari origin yang sama.

## Pengaturan

Disimpan di `localStorage` kunci `usbAiRemote.v2`.

| Field | Arti |
|---|---|
| ESP32-S3 Local IP | kosong = URL relatif; terisi = `http://<ip>/api/...` |
| Endpoint AI | URL lengkap `POST /api/chat` bridge |
| Token ESP32 | `API_TOKEN` firmware, dikirim sebagai Bearer ke ESP32 |
| Token Bridge | `BRIDGE_TOKEN` bridge, dikirim sebagai Bearer ke bridge |
| Sensitivitas | 1..4, langkah 0.5, untuk touchpad |

Token ESP32 dan token bridge adalah dua nilai berbeda. Token disimpan di
browser, bukan di source. Gunakan koneksi LAN tepercaya; UI memakai HTTP biasa.

Migrasi dari kunci lama `usbAiRemote`:

- IP lama `192.168.4.1` menjadi kosong (UI memakai URL relatif).
- Endpoint lama berakhiran `/agent` menjadi `/api/chat`.
- Token lama hanya diisi ke field token ESP32; token bridge harus diisi ulang.

## Perilaku

### Status

- Polling `/api/status` setiap 5 detik.
- Pill "Connected" hanya jika HTTP sukses, `ok:true`, dan `hid:true`.
- `hid:false` menampilkan "ESP32: HID off" dan kotak peringatan.
- Mode `STA`/`AP` dan IP ditampilkan di bawah pill.
- Bridge dicek lewat `GET /health`; endpoint kosong berarti "belum diatur".

### Chat AI

- Prompt dikirim ke bridge dengan header Bearer token bridge.
- Bridge mengembalikan `{reply, actions}`; UI menampilkan `reply` sebagai teks.
- Aksi dijalankan berurutan ke ESP32, satu request per aksi.
- `busy` diulang sekali setelah 300 ms. Error lain menghentikan urutan.
- `delay` hanya ditangani di UI dan tidak pernah dikirim ke firmware.
- Maksimal aksi dan validasi tetap milik bridge/firmware.

### Mode lokal (tanpa AI)

- Jika Endpoint AI kosong, chat langsung memakai pencocok perintah lokal di
  `assets/js/local.js`; tidak ada request ke bridge.
- Jika bridge gagal (jaringan/timeout/error), UI memberi tahu lalu beralih ke
  mode lokal pada prompt yang sama.
- Bubble hasil lokal selalu diberi badge "Mode lokal (tanpa AI)".
- Perintah yang didukung: kunci layar, slide berikutnya/sebelumnya, volume
  naik/turun, mute, play/pause, buka terminal, tampilkan desktop, screenshot,
  plus demo "Buka Notepad dan tulis <teks>" dan
  "Buka browser dan cari <kata>".
- Demo memakai `GUI+R`, delay di UI, `Ctrl+L`, `type`, dan `ENTER`; teks
  dipotong ke ASCII/Latin maksimal 200 karakter.
- Kalimat yang tidak dikenali dibalas daftar contoh, bukan pesan error.
- Endpoint terisi dan bridge sehat tetap memakai bridge.

### Macro

- Dikirim langsung ke ESP32 tanpa AI.
- `busy` diulang sekali per aksi.
- Macro Terminal memakai `GUI+R`, delay 600 ms, `type "cmd"`, lalu `ENTER`.
  Ini perlu diverifikasi di Windows target; belum diuji di board.
- Macro lain: copy/paste/undo/save/tab/alt-tab/desktop/lock, media, slide,
  screenshot, dan task manager.

### Touchpad

- Pointer event mouse dan sentuh.
- Maksimal satu request `/api/execute` berjalan pada satu waktu.
- Gerakan selama request berjalan diakumulasi; setelah request selesai delta
  berikutnya dikirim. Ini mencegah banjir request.
- Delta per request dibatasi -127..127; sisa delta dipertahankan.
- Ketuk tanpa geser (di bawah 8 px) menjadi klik kiri.
- Geser tidak menghasilkan klik.
- Error `busy` dibuang tanpa retry; error lain memunculkan toast (dibatasi).

### Direct type

- Hanya ASCII printable 0x20..0x7E plus newline/tab.
- Maksimal 256 karakter.
- UI menolak teks tidak valid sebelum mengirim ke ESP32.

## Error yang dipetakan

| Kode | Pesan UI |
|---|---|
| `busy` | ESP32 sibuk, coba lagi |
| `timeout` | Timeout, perangkat tidak merespons |
| `unauthorized` / HTTP 401 | Token salah atau kosong |
| `payload_too_large` / HTTP 413 | Payload terlalu besar |
| `invalid_json` | JSON ditolak perangkat |
| `unknown_cmd:<x>` | Perintah tidak dikenal firmware |
| `invalid_key:<x>` | Nama tombol tidak ada di whitelist |
| `invalid_media:<x>` | Media key tidak valid |
| `text_non_ascii` | Teks harus ASCII printable |
| `hid_not_ready` | HID belum siap, cek kabel USB |
| `llm_error` | Bridge gagal menghubungi LLM |
| `invalid_llm_response` | Respons LLM tidak valid |

Firmware dapat mengembalikan HTTP 200 dengan `ok:false`. UI tidak menganggap
HTTP 200 sebagai sukses; UI selalu memeriksa `ok:true`.

## Build dan test

Dari root project:

```powershell
npm install
npx playwright install chromium
npm run ui:build
npm run ui:test
```

`npm run ui:build` menjalankan `tools/build-icons.js` lalu Tailwind CLI.
Ulangi setelah mengubah `index.html` atau kelas Tailwind di JavaScript.

Mock server untuk mencoba manual:

```powershell
npm run ui:serve
```

Buka `http://127.0.0.1:4173/` dari komputer yang sama. Isi:

- ESP IP: kosong
- Endpoint AI: `http://127.0.0.1:4173/api/chat`
- Token ESP32: `test-esp-token`
- Token Bridge: `test-bridge-token`

Mock hanya untuk desktop/browser lokal. Ponsel tidak bisa memakai `127.0.0.1`
milik komputer.

## Ukuran LittleFS

Partisi LittleFS: 3.456 KiB (3.538.944 byte). Ukuran folder `data` setelah build
dilaporkan di checkpoint 3.5. Tidak ada uploadfs yang dijalankan.

## Belum teruji tanpa board

- Enumerasi USB HID dan pengiriman tombol/mouse/media nyata ke PC.
- `hidBegin()`/`hidReady()`, kondisi `busy`, timeout HID, dan antrean firmware.
- `/api/status` dan `/api/execute` dari firmware sungguhan.
- Wi-Fi STA/AP, mDNS, CORS, dan serving LittleFS di board.
- Upload LittleFS dan perilaku browser ponsel saat terhubung ke AP ESP32.
- Macro multi-langkah pada Windows target, terutama Terminal.
- Provider LLM nyata dan deployment serverless bridge.
