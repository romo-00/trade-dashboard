import os
from datetime import datetime, timezone

import pandas as pd
import requests
import streamlit as st


st.set_page_config(page_title="MT5 Account Monitor", page_icon="M5", layout="wide")


def secret_value(name, default=""):
    try:
        return st.secrets[name]
    except Exception:
        return os.getenv(name, default)


SUPABASE_URL = str(secret_value("SUPABASE_URL")).rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = str(secret_value("SUPABASE_SERVICE_ROLE_KEY"))
CONNECTOR_ID = str(secret_value("CONNECTOR_ID", "family-main"))


def supabase_headers(prefer=None):
    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    return headers


def supabase_get(table, params=None):
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        return []
    response = requests.get(
        f"{SUPABASE_URL}/rest/v1/{table}",
        headers=supabase_headers(),
        params=params or {},
        timeout=20,
    )
    response.raise_for_status()
    return response.json()


@st.cache_data(ttl=20)
def load_latest(connector_id):
    return supabase_get(
        "mt5_latest_snapshots",
        {
            "connector_id": f"eq.{connector_id}",
            "select": "*",
            "order": "account_name.asc",
        },
    )


@st.cache_data(ttl=20)
def load_history(connector_id, limit=300):
    return supabase_get(
        "mt5_history_deals",
        {
            "connector_id": f"eq.{connector_id}",
            "select": "*",
            "order": "time_done.desc",
            "limit": str(limit),
        },
    )


def money(value):
    return f"${float(value or 0):,.2f}"


def number(value):
    return f"{float(value or 0):,.2f}"


def age_text(value):
    if not value:
        return "never"
    try:
        refreshed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return value
    seconds = max(0, int((datetime.now(timezone.utc) - refreshed).total_seconds()))
    if seconds < 60:
        return f"{seconds}s ago"
    if seconds < 3600:
        return f"{seconds // 60}m ago"
    return f"{seconds // 3600}h ago"


def style_page():
    st.markdown(
        """
        <style>
        .stApp {
            background: #0f1418;
            color: #e4e9ef;
        }
        [data-testid="stMetric"] {
            background: linear-gradient(180deg, #202a33, #192129);
            border: 1px solid #2b3844;
            border-radius: 8px;
            padding: 16px;
        }
        [data-testid="stMetricValue"] {
            color: #e4e9ef;
        }
        .status-ok {
            color: #5fd37c;
            font-weight: 700;
        }
        .status-error {
            color: #ee6b6b;
            font-weight: 700;
        }
        .caption-box {
            color: #94a2ae;
            border: 1px solid #2b3844;
            border-radius: 8px;
            padding: 12px 14px;
            background: #141b21;
        }
        </style>
        """,
        unsafe_allow_html=True,
    )


style_page()

left, right = st.columns([0.72, 0.28], vertical_alignment="center")
with left:
    st.title("MT5 Account Monitor")
    st.caption("Read-only account monitoring from local MT5 connectors.")
with right:
    if st.button("Refresh dashboard", use_container_width=True):
        st.cache_data.clear()
        st.rerun()

if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
    st.error("Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Streamlit secrets before deploying.")
    st.stop()

with st.sidebar:
    st.header("Workspace")
    connector_id = st.text_input("Connector ID", value=CONNECTOR_ID)
    st.caption("Use the same Connector ID in your dad's local connector config.")
    history_limit = st.slider("History rows", 50, 1000, 300, 50)

latest = load_latest(connector_id)
history = load_history(connector_id, history_limit)

accounts_df = pd.DataFrame(latest)
history_df = pd.DataFrame(history)

if accounts_df.empty:
    st.info("No account snapshots have been uploaded yet. Start the Windows MT5 connector on the trading computer.")
    st.stop()

connected = accounts_df[accounts_df["status"].eq("connected")] if "status" in accounts_df else accounts_df
total_balance = accounts_df["balance"].fillna(0).sum() if "balance" in accounts_df else 0
total_equity = accounts_df["equity"].fillna(0).sum() if "equity" in accounts_df else 0
open_lots = accounts_df["open_lots"].fillna(0).sum() if "open_lots" in accounts_df else 0

m1, m2, m3, m4 = st.columns(4)
m1.metric("Accounts", len(accounts_df), f"{len(connected)} connected")
m2.metric("Balance", money(total_balance))
m3.metric("Equity", money(total_equity))
m4.metric("Open Lots", number(open_lots))

tabs = st.tabs(["Accounts", "Trades", "History", "Connector Health"])

with tabs[0]:
    view = accounts_df.rename(
        columns={
            "account_name": "Account",
            "account_login": "Login",
            "server": "Server",
            "app": "App",
            "balance": "Balance",
            "equity": "Equity",
            "equity_percent": "Equity %",
            "open_trades": "Open Trades",
            "open_lots": "Open Lots",
            "pending_trades": "Pending",
            "day_profit": "Day",
            "week_profit": "Week",
            "month_profit": "Month",
            "total_profit": "Total",
            "status": "Status",
            "last_error": "Last Error",
            "refreshed_at": "Refreshed",
        }
    )
    keep = [
        "Status",
        "Account",
        "Login",
        "Server",
        "Balance",
        "Equity",
        "Equity %",
        "Open Trades",
        "Open Lots",
        "Pending",
        "Day",
        "Week",
        "Month",
        "Total",
        "Refreshed",
        "Last Error",
    ]
    st.dataframe(view[[column for column in keep if column in view]], use_container_width=True, hide_index=True)

with tabs[1]:
    trade_rows = []
    for account in latest:
        for trade in account.get("open_positions") or []:
            trade_rows.append(
                {
                    "Account": f"{account.get('account_name')} ({account.get('account_login')})",
                    "Symbol": trade.get("symbol"),
                    "Side": trade.get("typeLabel") or trade.get("type"),
                    "Volume": trade.get("volume"),
                    "Open Price": trade.get("price_open"),
                    "Profit": trade.get("profit"),
                }
            )
    trades_df = pd.DataFrame(trade_rows)
    if trades_df.empty:
        st.info("No open trades in the latest uploaded snapshots.")
    else:
        st.dataframe(trades_df, use_container_width=True, hide_index=True)

with tabs[2]:
    if history_df.empty:
        st.info("No history deals uploaded yet.")
    else:
        view = history_df.rename(
            columns={
                "account_name": "Account",
                "account_login": "Login",
                "time_done": "Time",
                "symbol": "Symbol",
                "side": "Side",
                "volume": "Volume",
                "price": "Price",
                "profit": "Profit",
                "ticket": "Ticket",
            }
        )
        keep = ["Time", "Account", "Login", "Symbol", "Side", "Volume", "Price", "Profit", "Ticket"]
        st.dataframe(view[[column for column in keep if column in view]], use_container_width=True, hide_index=True)

with tabs[3]:
    health = accounts_df[["account_name", "account_login", "status", "last_error", "refreshed_at"]].copy()
    health["age"] = health["refreshed_at"].apply(age_text)
    st.dataframe(
        health.rename(
            columns={
                "account_name": "Account",
                "account_login": "Login",
                "status": "Status",
                "last_error": "Last Error",
                "refreshed_at": "Last Refresh",
                "age": "Age",
            }
        ),
        use_container_width=True,
        hide_index=True,
    )
