@echo off
setlocal
cd /d "%~dp0"
py -3 -c "import sys; sys.exit(sys.version_info < (3, 8))" >nul 2>nul
if not errorlevel 1 (
    py -3 app.py --open
    goto selesai
)
python -c "import sys; sys.exit(sys.version_info < (3, 8))" >nul 2>nul
if not errorlevel 1 (
    python app.py --open
    goto selesai
)
echo Python 3.8 atau lebih baru belum ditemukan. Buka Panduan_Aplikasi.txt untuk petunjuk.
:selesai
pause
