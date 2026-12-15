@echo off
REM build_firmware.bat - build firmware (tanpa upload)
REM pio.exe tidak ada di PATH; panggil lewat path lengkap.
cd /d "%~dp0..\firmware-esp32s3"
"%USERPROFILE%\.platformio\penv\Scripts\pio.exe" run
