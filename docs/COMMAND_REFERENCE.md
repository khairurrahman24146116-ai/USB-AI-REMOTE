# Command Reference

Status: diimplementasikan di firmware (`hid_controller`) dan divalidasi ulang
oleh bridge (`command_parser`). Satu request `/api/execute` berisi satu aksi.
Bridge mengembalikan maksimal 10 aksi; HP mengirimkannya satu per satu.

## Aksi

| cmd | Field | Contoh |
|---|---|---|
| `key` | `key` | `{"cmd":"key","key":"ENTER"}` |
| `combo` | `keys[]` | `{"cmd":"combo","keys":["GUI","L"]}` |
| `type` | `text` | `{"cmd":"type","text":"halo"}` |
| `media` | `key` | `{"cmd":"media","key":"VOL_UP"}` |
| `mouse_move` | `dx`, `dy` | `{"cmd":"mouse_move","dx":10,"dy":-5}` |
| `mouse_click` | `button` | `{"cmd":"mouse_click","button":"left"}` |
| `mouse_scroll` | `amount` | `{"cmd":"mouse_scroll","amount":3}` |

Catatan:
- `media` memakai field **`key`**, bukan `media`.
- `type` hanya ASCII printable (0x20-0x7E) plus `\n` dan `\t`; maksimal 256 karakter.
- `combo` maksimal 6 tombol unik; modifier dulu, lalu tombol utama.
- `mouse_move` dan `mouse_scroll` memakai integer -127..127.
- Aksi dengan cmd/tombol/field di luar whitelist dibuang oleh bridge.

## Whitelist tombol

`GUI`, `CTRL`, `ALT`, `SHIFT`, `ENTER`, `ESC`, `TAB`, `BACKSPACE`, `SPACE`,
`DELETE`, `HOME`, `END`, `PAGE_UP`, `PAGE_DOWN`, `UP`, `DOWN`, `LEFT`, `RIGHT`,
`F1`-`F12`, `A`-`Z`, `0`-`9`.

Huruf dan angka tidak case-sensitive pada input bridge/firmware; output
dinormalisasi ke huruf besar.

## Whitelist media

`PLAY_PAUSE`, `MUTE`, `VOL_UP`, `VOL_DOWN`, `NEXT`, `PREV`.

## Whitelist tombol mouse

`left`, `right`, `middle` (input dinormalisasi ke huruf kecil).

## Respons firmware

`{"ok":true}` atau `{"ok":false,"error":"..."}`. Contoh error:
`unauthorized`, `invalid_json`, `invalid_cmd`, `missing_cmd`, `unknown_cmd`,
`invalid_key`, `invalid_keys`, `too_many_keys`, `invalid_text`, `text_too_long`,
`text_non_ascii`, `invalid_media`, `invalid_button`, `dx_out_of_range`,
`amount_out_of_range`, `busy`, `timeout`.

Bridge mengembalikan `{reply, actions}`; error bridge memakai
`{error:"..."}` (mis. `unauthorized`, `invalid_prompt`, `llm_error`).
