@echo off
REM upload_firmware.bat - upload firmware ke ESP32-S3
REM JANGAN dijalankan tanpa izin. pio.exe dipanggil lewat path lengkap.
cd /d "%~dp0..\firmware-esp32s3"
"%USERPROFILE%\.platformio\penv\Scripts\pio.exe" run -t upload
