# Deployment Steps

This is the practical checklist.

## 1. Create Supabase Project

1. Go to Supabase and create a new project.
2. Open the SQL editor.
3. Paste everything from `supabase_schema.sql`.
4. Run it.
5. Go to Project Settings > API.
6. Copy:
   - Project URL
   - `service_role` key

Keep the service role key private.

## 2. Push This Folder To GitHub

From `C:\trade-dashboard`:

```powershell
git init
git add .
git commit -m "Initial MT5 Streamlit dashboard"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
git push -u origin main
```

Before pushing, make sure you did not add real connector files:

```powershell
git status
```

Do not commit:

- `connector_config.json`
- `connector_accounts.json`
- `.streamlit/secrets.toml`

## 3. Deploy Streamlit

1. Go to Streamlit Community Cloud.
2. Sign in with GitHub.
3. Choose this GitHub repo.
4. Set main file path to:

```text
streamlit_app.py
```

5. Open app secrets and add:

```toml
SUPABASE_URL = "https://YOUR_PROJECT_REF.supabase.co"
SUPABASE_SERVICE_ROLE_KEY = "YOUR_SERVICE_ROLE_KEY"
CONNECTOR_ID = "family-main"
```

6. Deploy.

When you push future GitHub updates, Streamlit Cloud will redeploy from the repo.

## 4. Set Up Dad's Computer

On your dad's Windows computer:

1. Install MetaTrader 5.
2. Log into the MT5 account at least once in the terminal.
3. Install Python 3 from python.org if needed.
4. Put this project folder somewhere simple, for example:

```text
C:\MT5AccountMonitor
```

5. Double-click:

```text
setup_connector.bat
```

6. Edit `connector_config.json`:

```json
{
  "connector_id": "family-main",
  "supabase_url": "https://YOUR_PROJECT_REF.supabase.co",
  "supabase_service_role_key": "YOUR_SERVICE_ROLE_KEY",
  "interval_seconds": 300
}
```

7. Edit `connector_accounts.json`:

```json
[
  {
    "name": "Dad Main",
    "login": "12345678",
    "server": "Broker-Live",
    "investor_password": "READ_ONLY_PASSWORD",
    "terminal_path": ""
  }
]
```

If MT5 does not connect to the right terminal, set `terminal_path`, for example:

```text
C:\Program Files\MetaTrader 5\terminal64.exe
```

## 5. Test Dad's Connector

Double-click:

```text
run_connector_once.bat
```

Then open the Streamlit dashboard and press refresh.

If it works, run:

```text
run_connector_loop.bat
```

That keeps uploading every `interval_seconds`.

## 6. Make It Start Automatically Later

Once the connector is proven, create a Windows Task Scheduler task that runs:

```text
C:\MT5AccountMonitor\run_connector_loop.bat
```

Set it to run when your dad logs in.
