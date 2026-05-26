# MT5 Account Monitor

Hosted Streamlit dashboard plus a local Windows MT5 connector.

The important architecture:

```text
Dad's Windows PC + MT5 terminal
  -> mt5_connector.py
  -> Supabase database
  -> Streamlit dashboard
```

Streamlit Cloud cannot connect directly to MT5 because MT5 needs a Windows terminal installed locally. The connector handles that part.

## Repo Files

- `streamlit_app.py` - hosted Streamlit dashboard.
- `mt5_connector.py` - Windows connector that reads MT5 and uploads snapshots.
- `mt5_bridge.py` - local MT5 read-only bridge.
- `supabase_schema.sql` - database tables.
- `requirements.txt` - packages for Streamlit Cloud.
- `connector-requirements.txt` - packages for the Windows connector.
- `setup_connector.bat` - creates connector config files.
- `run_connector_once.bat` - tests one upload.
- `run_connector_loop.bat` - keeps uploading on a timer.

## Local Streamlit Test

```powershell
pip install -r requirements.txt
streamlit run streamlit_app.py
```

You need Streamlit secrets or environment variables:

```toml
SUPABASE_URL = "https://YOUR_PROJECT_REF.supabase.co"
SUPABASE_SERVICE_ROLE_KEY = "YOUR_SERVICE_ROLE_KEY"
CONNECTOR_ID = "family-main"
```

## Connector Test On Windows

```powershell
python mt5_connector.py --setup
```

Then edit:

- `connector_config.json`
- `connector_accounts.json`

Install connector dependencies:

```powershell
python -m pip install -r connector-requirements.txt
```

Run one upload:

```powershell
python mt5_connector.py --once
```

Run continuously:

```powershell
python mt5_connector.py
```

## Security

Do not commit these files:

- `connector_config.json`
- `connector_accounts.json`
- `.streamlit/secrets.toml`

The connector uses investor passwords locally on the Windows machine. The cloud app only receives read-only account snapshots and history rows.
