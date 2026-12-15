# API Documentation

Status: endpoint firmware diimplementasikan pada Langkah 3.3; endpoint bridge
diimplementasikan dan diuji lokal (MOCK) pada Langkah 3.4; UI memakai endpoint
ini dan diuji dengan mock server pada Langkah 3.5. Board dan provider LLM nyata
belum diuji.

## Firmware ESP32-S3

Semua endpoint firmware memakai `Authorization: Bearer <ESP32_TOKEN>`.
Jika `API_TOKEN` kosong, semua request API ditolak 401. Body maksimum 2048 byte.

### GET `/api/status`

Respons:

```json
{ "ok": true, "mode": "STA", "ip": "192.168.1.10", "hid": true }
```

`mode` bernilai `STA`, `AP`, atau `NONE`.

### POST `/api/execute`

Body berisi **satu** aksi (lihat `COMMAND_REFERENCE.md`). Satu request hanya
menjalankan satu aksi HID.

```json
{ "cmd": "key", "key": "ENTER" }
```

Respons sukses: `{"ok":true}`. Gagal: `{"ok":false,"error":"..."}`.
Error antara lain `unauthorized`, `invalid_json`, `invalid_cmd`, `missing_cmd`,
`unknown_cmd`, `busy`, `timeout`, `invalid_key`, `invalid_keys`,
`too_many_keys`, `invalid_text`, `text_too_long`, `text_non_ascii`,
`invalid_media`, `invalid_button`, `dx_out_of_range`, `amount_out_of_range`.

CORS aktif. `OPTIONS` mengembalikan 204.

## Bridge Node.js

### GET `/health`

Tanpa token. Respons: `{ "ok": true, "provider": "mock", "mock": true }`.

### POST `/api/chat`

Auth: `Authorization: Bearer <BRIDGE_TOKEN>` atau field `token` di body.
`Content-Type: application/json` atau `text/plain` diterima. Body limit default
16384 byte; prompt maksimum default 4000 karakter.

Request:

```json
{ "prompt": "volume naik", "token": "opsional" }
```

Respons sukses:

```json
{
  "reply": "Mode MOCK: 1 aksi disiapkan.",
  "actions": [{ "cmd": "media", "key": "VOL_UP" }]
}
```

`actions` maksimal 10, hanya berisi field yang diizinkan, dan sudah dinormalisasi.
Aksi tidak valid dibuang. Bridge tidak meneruskan teks mentah LLM atau field asing.

Error:

| Status | Body | Arti |
|---|---|---|
| 400 | `{"error":"invalid_prompt"}` | prompt kosong/bukan string |
| 400 | `{"error":"invalid_json"}` | body JSON rusak |
| 401 | `{"error":"unauthorized"}` | token salah/kosong |
| 413 | `{"error":"payload_too_large"}` | body melebihi batas |
| 413 | `{"error":"prompt_too_large"}` | prompt melebihi batas |
| 502 | `{"error":"llm_error"}` | provider gagal/timeout |
| 502 | `{"error":"invalid_llm_response"}` | output LLM bukan JSON valid |

Catatan: bridge **tidak** memanggil ESP32. HP menerima `actions` lalu memanggil
`/api/execute` ESP32 satu per satu.

## Pemakaian oleh UI

- Status memakai `GET /api/status` dengan Bearer token ESP32.
- Setiap aksi memakai `POST /api/execute` dengan satu objek `{cmd,...}`.
- Chat memakai `POST /api/chat` dengan Bearer token bridge.
- UI selalu memeriksa `ok:true`, termasuk saat HTTP 200.
- UI tidak pernah mengirim `delay` ke firmware; delay macro ditangani lokal.
- Panduan perilaku UI: `docs/UI_GUIDE.md`.
