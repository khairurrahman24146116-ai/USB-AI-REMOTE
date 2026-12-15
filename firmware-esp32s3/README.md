# firmware-esp32s3

Firmware ESP32-S3 N16R8 (PlatformIO, Arduino framework).

**Status: Langkah 3.5. Firmware build sukses (3.3), UI dimigrasikan dan diuji
lokal dengan mock server. Belum diuji di board. Jangan di-flash atau uploadfs
tanpa izin.**

## Modul (`src/`)

| File | Tanggung jawab |
|---|---|
| `main.cpp` | Titik masuk: `setup()` / `loop()`, memanggil modul lain |
| `config.h` | Konstanta konfigurasi dan fallback secret |
| `secrets.example.h` | Contoh token/Wi-Fi; salin ke `secrets.h` |
| `wifi_manager.*` | Wi-Fi STA + AP fallback, retry, mDNS |
| `hid_controller.*` | USB HID keyboard/mouse; whitelist dan eksekusi aksi |
| `api_server.*` | `/api/status`, `/api/execute`, auth, CORS, LittleFS |

## Secret

Token dan kredensial Wi-Fi tidak ditulis di source. Buat `src/secrets.h` dari
`secrets.example.h`; file itu sudah di `.gitignore`. Tanpa file tersebut build
memakai fallback dan API menolak token kosong.

## Build

```powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run
```

Jalankan dari folder ini. Upload/flash **tidak** dijalankan pada tahap ini.
Skrip upload tersedia di `../scripts/` tetapi hanya untuk setelah checkpoint
dan izin eksplisit.

## Web UI

UI statis ada di `data/`. Build ulang aset lokal dari root project:

```powershell
npm run ui:build
npm run ui:test
```

Ukuran `data/` saat checkpoint: 79.503 byte (77,6 KiB) dari 3.538.944 byte
partisi LittleFS. `uploadfs` belum dijalankan.
