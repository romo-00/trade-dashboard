import json
import sys
from datetime import datetime, timedelta


def fail(message):
    print(json.dumps({"error": message}), file=sys.stderr)
    sys.exit(1)


try:
    import MetaTrader5 as mt5
except Exception as exc:
    fail(
        "Python package MetaTrader5 is not installed. Install Python 3 and run: "
        "python -m pip install MetaTrader5"
    )


def item_to_dict(item):
    if item is None:
        return {}
    data = item._asdict() if hasattr(item, "_asdict") else dict(item)
    return {key: value for key, value in data.items() if isinstance(value, (str, int, float, bool, type(None)))}


def profit_from_deal(deal):
    data = item_to_dict(deal)
    return float(data.get("profit", 0) or 0) + float(data.get("swap", 0) or 0) + float(data.get("commission", 0) or 0)


def deal_type_label(value):
    labels = {
        getattr(mt5, "DEAL_TYPE_BUY", 0): "buy",
        getattr(mt5, "DEAL_TYPE_SELL", 1): "sell",
        getattr(mt5, "DEAL_TYPE_BALANCE", 2): "balance",
        getattr(mt5, "DEAL_TYPE_CREDIT", 3): "credit",
        getattr(mt5, "DEAL_TYPE_CHARGE", 4): "charge",
        getattr(mt5, "DEAL_TYPE_CORRECTION", 5): "correction",
        getattr(mt5, "DEAL_TYPE_BONUS", 6): "bonus",
        getattr(mt5, "DEAL_TYPE_COMMISSION", 7): "commission",
        getattr(mt5, "DEAL_TYPE_COMMISSION_DAILY", 8): "commission",
        getattr(mt5, "DEAL_TYPE_COMMISSION_MONTHLY", 9): "commission",
        getattr(mt5, "DEAL_TYPE_COMMISSION_AGENT_DAILY", 10): "agent commission",
        getattr(mt5, "DEAL_TYPE_COMMISSION_AGENT_MONTHLY", 11): "agent commission",
        getattr(mt5, "DEAL_TYPE_INTEREST", 12): "interest",
        getattr(mt5, "DEAL_TYPE_BUY_CANCELED", 13): "buy canceled",
        getattr(mt5, "DEAL_TYPE_SELL_CANCELED", 14): "sell canceled",
    }
    return labels.get(value, str(value))


def position_type_label(value):
    labels = {
        getattr(mt5, "POSITION_TYPE_BUY", 0): "buy",
        getattr(mt5, "POSITION_TYPE_SELL", 1): "sell",
    }
    return labels.get(value, str(value))


def entry_label(value):
    labels = {
        getattr(mt5, "DEAL_ENTRY_IN", 0): "in",
        getattr(mt5, "DEAL_ENTRY_OUT", 1): "out",
        getattr(mt5, "DEAL_ENTRY_INOUT", 2): "in/out",
        getattr(mt5, "DEAL_ENTRY_OUT_BY", 3): "out by",
    }
    return labels.get(value, str(value))


def deal_time(value):
    if not value:
        return ""
    return datetime.fromtimestamp(int(value)).isoformat()


def normalize_position(position):
    data = item_to_dict(position)
    data["typeLabel"] = position_type_label(data.get("type"))
    data["profitNet"] = profit_from_deal(position)
    return data


def normalize_deal(deal):
    data = item_to_dict(deal)
    data["typeLabel"] = deal_type_label(data.get("type"))
    data["entryLabel"] = entry_label(data.get("entry"))
    data["timeDone"] = deal_time(data.get("time"))
    data["profitNet"] = round(profit_from_deal(deal), 2)
    return data


def is_terminal_history_row(deal):
    data = item_to_dict(deal)
    deal_type = data.get("type")
    entry = data.get("entry")
    net_profit = round(profit_from_deal(deal), 2)
    trade_types = {getattr(mt5, "DEAL_TYPE_BUY", 0), getattr(mt5, "DEAL_TYPE_SELL", 1)}
    closing_entries = {
        getattr(mt5, "DEAL_ENTRY_OUT", 1),
        getattr(mt5, "DEAL_ENTRY_INOUT", 2),
        getattr(mt5, "DEAL_ENTRY_OUT_BY", 3),
    }
    balance_types = {
        getattr(mt5, "DEAL_TYPE_BALANCE", 2),
        getattr(mt5, "DEAL_TYPE_CREDIT", 3),
        getattr(mt5, "DEAL_TYPE_CHARGE", 4),
        getattr(mt5, "DEAL_TYPE_CORRECTION", 5),
        getattr(mt5, "DEAL_TYPE_BONUS", 6),
    }
    return (deal_type in trade_types and (entry in closing_entries or net_profit != 0)) or deal_type in balance_types


def profit_since(start):
    deals = mt5.history_deals_get(start, datetime.now())
    if deals is None:
        return 0.0
    return sum(profit_from_deal(deal) for deal in deals)


def main():
    try:
        payload = json.loads(sys.stdin.read() or "{}")
    except json.JSONDecodeError:
        fail("Bridge received invalid JSON.")

    account = payload.get("account") or {}
    login = int(account.get("login") or 0)
    password = str(account.get("password") or "")
    server = str(account.get("server") or "")
    terminal_path = str(account.get("terminalPath") or "")

    if not login or not password or not server:
        fail("Login, server, and investor password are required.")

    if terminal_path:
        initialized = mt5.initialize(path=terminal_path)
    else:
        initialized = mt5.initialize()
    if not initialized:
        fail(f"MT5 initialize failed: {mt5.last_error()}")

    try:
        if not mt5.login(login=login, password=password, server=server):
            fail(f"MT5 login failed: {mt5.last_error()}")

        info = mt5.account_info()
        if info is None:
            fail(f"MT5 account_info failed: {mt5.last_error()}")

        positions = mt5.positions_get() or []
        orders = mt5.orders_get() or []
        now = datetime.now()
        day_start = datetime(now.year, now.month, now.day)
        week_start = day_start - timedelta(days=day_start.weekday())
        month_start = datetime(now.year, now.month, 1)
        all_start = datetime(2000, 1, 1)

        trades = [normalize_position(position) for position in positions]
        history_deals = mt5.history_deals_get(all_start, now) or []
        history = [normalize_deal(deal) for deal in history_deals if is_terminal_history_row(deal)][-200:]

        balance = float(info.balance)
        equity = float(info.equity)
        output = {
            "login": login,
            "name": getattr(info, "name", ""),
            "server": server,
            "currency": getattr(info, "currency", ""),
            "balance": balance,
            "equity": equity,
            "equityPercent": round((equity / balance) * 100, 2) if balance else 0,
            "openTrades": len(positions),
            "openLots": round(sum(float(getattr(position, "volume", 0) or 0) for position in positions), 2),
            "pendingTrades": len(orders),
            "pendingLots": round(sum(float(getattr(order, "volume_current", 0) or 0) for order in orders), 2),
            "day": round(profit_since(day_start), 2),
            "week": round(profit_since(week_start), 2),
            "month": round(profit_since(month_start), 2),
            "total": round(profit_since(all_start), 2),
            "trades": trades,
            "history": history,
        }
        print(json.dumps(output))
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
