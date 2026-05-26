import argparse
import json
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests


ROOT = Path(__file__).resolve().parent
CONFIG_PATH = ROOT / "connector_config.json"
ACCOUNTS_PATH = ROOT / "connector_accounts.json"
BRIDGE_PATH = ROOT / "mt5_bridge.py"


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def load_json(path, fallback):
    if not path.exists():
        return fallback
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def save_json(path, value):
    with path.open("w", encoding="utf-8") as handle:
        json.dump(value, handle, indent=2)
        handle.write("\n")


def supabase_headers(config, prefer=None):
    key = config["supabase_service_role_key"]
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    return headers


def supabase_url(config, table):
    return f"{config['supabase_url'].rstrip('/')}/rest/v1/{table}"


def postgrest_upsert(config, table, rows, on_conflict):
    if not rows:
        return
    response = requests.post(
        supabase_url(config, table),
        headers=supabase_headers(config, "resolution=merge-duplicates,return=minimal"),
        params={"on_conflict": on_conflict},
        json=rows,
        timeout=30,
    )
    response.raise_for_status()


def postgrest_insert(config, table, rows):
    if not rows:
        return
    response = requests.post(
        supabase_url(config, table),
        headers=supabase_headers(config, "return=minimal"),
        json=rows,
        timeout=30,
    )
    if response.status_code == 409:
        return
    response.raise_for_status()


def run_bridge(account):
    payload = {
        "action": "snapshot",
        "account": {
            "login": int(account["login"]),
            "server": account["server"],
            "password": account["investor_password"],
            "terminalPath": account.get("terminal_path", ""),
        },
    }
    child = subprocess.run(
        [sys.executable, str(BRIDGE_PATH)],
        input=json.dumps(payload),
        text=True,
        capture_output=True,
        cwd=str(ROOT),
        timeout=90,
    )
    if child.returncode != 0:
        raise RuntimeError(child.stderr.strip() or child.stdout.strip() or "MT5 bridge failed.")
    return json.loads(child.stdout)


def latest_row(config, account, snapshot=None, error=""):
    snapshot = snapshot or {}
    balance = float(snapshot.get("balance") or 0)
    equity = float(snapshot.get("equity") or 0)
    return {
        "connector_id": config["connector_id"],
        "account_login": str(account["login"]),
        "account_name": account["name"],
        "server": account["server"],
        "app": "MT5",
        "status": "error" if error else "connected",
        "last_error": error,
        "refreshed_at": utc_now(),
        "balance": balance,
        "equity": equity,
        "equity_percent": float(snapshot.get("equityPercent") or ((equity / balance) * 100 if balance else 0)),
        "open_trades": int(snapshot.get("openTrades") or 0),
        "open_lots": float(snapshot.get("openLots") or 0),
        "pending_trades": int(snapshot.get("pendingTrades") or 0),
        "pending_lots": float(snapshot.get("pendingLots") or 0),
        "day_profit": float(snapshot.get("day") or 0),
        "week_profit": float(snapshot.get("week") or 0),
        "month_profit": float(snapshot.get("month") or 0),
        "total_profit": float(snapshot.get("total") or 0),
        "open_positions": snapshot.get("trades") or [],
    }


def history_rows(config, account, snapshot):
    rows = []
    for deal in snapshot.get("history") or []:
        ticket = str(deal.get("ticket") or deal.get("position_id") or deal.get("order") or "")
        if not ticket:
            continue
        rows.append(
            {
                "connector_id": config["connector_id"],
                "account_login": str(account["login"]),
                "account_name": account["name"],
                "ticket": ticket,
                "time_done": deal.get("timeDone") or utc_now(),
                "symbol": deal.get("symbol") or "",
                "side": deal.get("typeLabel") or str(deal.get("type") or ""),
                "entry": deal.get("entryLabel") or str(deal.get("entry") or ""),
                "volume": float(deal.get("volume") or 0),
                "price": float(deal.get("price") or 0),
                "profit": float(deal.get("profitNet", deal.get("profit") or 0)),
                "raw": deal,
            }
        )
    return rows


def sync_once(config, accounts):
    latest_rows = []
    all_history_rows = []
    for account in accounts:
        try:
            print(f"Refreshing {account['name']} ({account['login']})...")
            snapshot = run_bridge(account)
            latest_rows.append(latest_row(config, account, snapshot))
            all_history_rows.extend(history_rows(config, account, snapshot))
        except Exception as exc:
            latest_rows.append(latest_row(config, account, error=str(exc)))
            print(f"  ERROR: {exc}")

    postgrest_upsert(config, "mt5_latest_snapshots", latest_rows, "connector_id,account_login")
    postgrest_upsert(config, "mt5_history_deals", all_history_rows, "connector_id,account_login,ticket")
    print(f"Uploaded {len(latest_rows)} snapshots and {len(all_history_rows)} history rows.")


def setup_files():
    if not CONFIG_PATH.exists():
        save_json(
            CONFIG_PATH,
            {
                "connector_id": "family-main",
                "supabase_url": "https://YOUR_PROJECT_REF.supabase.co",
                "supabase_service_role_key": "PASTE_SERVICE_ROLE_KEY_HERE",
                "interval_seconds": 300,
            },
        )
    if not ACCOUNTS_PATH.exists():
        save_json(
            ACCOUNTS_PATH,
            [
                {
                    "name": "Dad Account 1",
                    "login": "12345678",
                    "server": "Broker-Live",
                    "investor_password": "READ_ONLY_PASSWORD",
                    "terminal_path": "",
                }
            ],
        )
    print(f"Created/checked {CONFIG_PATH.name} and {ACCOUNTS_PATH.name}.")


def main():
    parser = argparse.ArgumentParser(description="Local MT5 connector for the Streamlit dashboard.")
    parser.add_argument("--setup", action="store_true", help="Create example config files.")
    parser.add_argument("--once", action="store_true", help="Run one sync and exit.")
    args = parser.parse_args()

    if args.setup:
        setup_files()
        return

    config = load_json(CONFIG_PATH, None)
    accounts = load_json(ACCOUNTS_PATH, None)
    if not config or not accounts:
        setup_files()
        print("Edit the config files, then run again.")
        return

    if args.once:
        sync_once(config, accounts)
        return

    interval = int(config.get("interval_seconds") or 300)
    while True:
        sync_once(config, accounts)
        print(f"Sleeping {interval} seconds...")
        time.sleep(interval)


if __name__ == "__main__":
    main()
