# Test UI

Status: Langkah 3.5. Test berjalan di Chromium headless dengan mock server.
Test ini tidak menguji USB HID, Wi-Fi, LittleFS, atau LLM nyata.

## Menjalankan

Dari root project:

```powershell
npm install
npx playwright install chromium
npm run ui:build
npm run ui:test
```

Screenshot hasil test ditulis ke `test/screenshots/`:

- `ui-chat.png`
- `ui-hid-off.png`
- `ui-macros.png`
- `ui-settings.png`
- `ui-touchpad.png`

Mock server manual:

```powershell
npm run ui:serve
```

Default: `http://127.0.0.1:4173/`, token `test-esp-token` dan
`test-bridge-token`. Token ini hanya untuk mock.

## Cakupan test

| Test | Yang dicek |
|---|---|
| UI lokal | status, tab, form password, tidak ada request CDN |
| HID false | pill "HID off", dot amber, kotak peringatan |
| Macro busy | dua request: pertama `busy`, retry kedua sukses |
| Token salah | request 401, toast token, status Disconnected |
| Touchpad | delta terakumulasi, maksimal satu request aktif, tap = klik kiri |
| Chat | prompt ke bridge, aksi media ke ESP32 |
| Error bridge | 502 `llm_error` tampil, tidak ada aksi |
| 413 | `prompt_too_large` dipetakan |
| `unknown_cmd` | error firmware dipetakan |
| Timeout | request execute dengan timeout pendek menjadi pesan timeout |
| Lokal tanpa endpoint | perintah lokal jalan ke ESP32, tanpa request bridge, badge lokal |
| Bridge mati | fallback ke mode lokal, pengguna diberi tahu, aksi tetap dikirim |
| Lokal tak dikenal | balasan berisi daftar contoh, bukan error, tanpa aksi |
| Demo Notepad | urutan `GUI+R`, `type notepad`, `ENTER`, `type <teks>` |
| Demo browser | urutan `GUI+R`, `type msedge`, `ENTER`, `Ctrl+L`, `type`, `ENTER` |

## Test host-side token Bearer

Test ini menguji parser/perbandingan `Authorization: Bearer` di
`firmware-esp32s3/src/auth_token.h` langsung di PC, tanpa board.

```powershell
npm run auth:test
```

Script `tools/test-auth-token.ps1` mencari `g++` atau `clang++` di PATH. Jika
tidak ada, test bisa dijalankan memakai Zig (`python -m ziglang c++`):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\test-auth-token.ps1 -ZigPython C:\path\to\python.exe
```

Cakupan: skema `Bearer`/`bearer`/`BEARER`, spasi berlebih, token benar, token
salah, panjang beda, header kosong, header tidak ada, dan `API_TOKEN` kosong.


## Kontrol mock

Mock menyediakan endpoint test tanpa auth:

```text
POST /__mock/control
GET  /__mock/requests
```

Contoh kontrol:

```json
{
  "hid": false,
  "busyCount": 1,
  "executeDelayMs": 120,
  "executeError": "unknown_cmd:FOO",
  "chatReply": "Volume dinaikkan.",
  "chatActions": [{"cmd": "media", "key": "VOL_UP"}],
  "chatErrorStatus": 502,
  "chatError": "llm_error",
  "resetRequests": true,
  "resetMetrics": true
}
```

Mock mencatat request `execute` dan `chat`, termasuk percobaan `execute` yang
401. `metrics.maxActiveExecute` dipakai untuk membuktikan touchpad tidak
mengirim lebih dari satu request bersamaan.

## Yang tidak bisa diuji tanpa board

- HID keyboard/mouse/media benar-benar sampai ke PC target.
- Enumerasi USB, `hidReady`, `busy`, timeout, dan antrean firmware.
- Auth/CORS/static dari firmware asli dan LittleFS.
- Wi-Fi STA/AP, mDNS, dan akses UI dari ponsel.
- Macro Terminal pada Windows target dan timing antar langkah.
- Provider LLM nyata, bridge serverless, dan deployment.
