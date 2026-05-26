@echo off
cd /d "%~dp0"
python -m pip install -r connector-requirements.txt
python mt5_connector.py --once
pause
