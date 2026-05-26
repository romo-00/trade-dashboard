const columns = [
  { key: "status", label: "", width: "52px", required: true },
  { key: "account", label: "Account", width: "240px" },
  { key: "app", label: "APP", width: "70px" },
  { key: "balance", label: "Balance", numeric: true },
  { key: "equity", label: "Equity", numeric: true },
  { key: "equityPercent", label: "Equity %", numeric: true },
  { key: "openTrades", label: "Open Trades (Lots)", numeric: true },
  { key: "pendingTrades", label: "Pending", numeric: true },
  { key: "day", label: "Day", numeric: true },
  { key: "week", label: "Week", numeric: true },
  { key: "month", label: "Month", numeric: true },
  { key: "total", label: "Total", numeric: true },
  { key: "lastRefresh", label: "Last Refresh", width: "170px" },
  { key: "actions", label: "", width: "96px", required: true },
];

const state = {
  accounts: [],
  activeTab: "accounts",
  search: "",
  pageSize: 25,
  page: 1,
  sortKey: "name",
  sortDirection: "asc",
  visibleColumns: new Set(columns.map((column) => column.key)),
  busy: false,
};

const elements = {
  metricAccounts: document.querySelector("#metricAccounts"),
  metricBalance: document.querySelector("#metricBalance"),
  metricEquity: document.querySelector("#metricEquity"),
  metricRisk: document.querySelector("#metricRisk"),
  accountsHeader: document.querySelector("#accountsHeader"),
  accountsBody: document.querySelector("#accountsBody"),
  paginationSummary: document.querySelector("#paginationSummary"),
  currentPage: document.querySelector("#currentPage"),
  previousPage: document.querySelector("#previousPage"),
  nextPage: document.querySelector("#nextPage"),
  pageSize: document.querySelector("#pageSize"),
  searchInput: document.querySelector("#searchInput"),
  columnsButton: document.querySelector("#columnsButton"),
  columnsPopover: document.querySelector("#columnsPopover"),
  addAccountButton: document.querySelector("#addAccountButton"),
  refreshAllButton: document.querySelector("#refreshAllButton"),
  accountDialog: document.querySelector("#accountDialog"),
  accountForm: document.querySelector("#accountForm"),
  tradesList: document.querySelector("#tradesList"),
  analysisCards: document.querySelector("#analysisCards"),
  historyList: document.querySelector("#historyList"),
  systemStatus: document.querySelector("#systemStatus"),
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Request failed.");
  return body;
}

function setBusy(value) {
  state.busy = value;
  elements.refreshAllButton.disabled = value;
  elements.addAccountButton.disabled = value;
  elements.systemStatus.textContent = value ? "Refreshing MT5 data..." : "Ready";
}

function money(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(Number(value || 0));
}

function decimal(value) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function accountLabel(account) {
  return `${account.name} (${account.login})`;
}

function formatDate(value) {
  if (!value) return "-";
  const dateValue = typeof value === "number" && value < 1000000000000 ? value * 1000 : value;
  return new Intl.DateTimeFormat("en-AU", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(dateValue));
}

function sideLabel(item) {
  if (item.typeLabel) return item.typeLabel;
  if (item.type === 0) return "buy";
  if (item.type === 1) return "sell";
  return item.type ?? "-";
}

function profitValue(item) {
  return Number(item.profitNet ?? item.profit ?? 0);
}

function appendCells(row, values) {
  values.forEach((value) => {
    const span = document.createElement("span");
    span.textContent = value;
    row.append(span);
  });
}

function statusSymbol(account) {
  if (account.status === "connected") return "ok";
  if (account.status === "error") return "!";
  return "-";
}

function getCellValue(account, key) {
  if (key === "status") return statusSymbol(account);
  if (key === "account") return accountLabel(account);
  if (key === "balance" || key === "equity" || key === "day" || key === "week" || key === "month" || key === "total") {
    return decimal(account[key]);
  }
  if (key === "equityPercent") return decimal(account.equityPercent);
  if (key === "openTrades") return `${account.openTrades || 0} (${decimal(account.openLots)})`;
  if (key === "pendingTrades") return `${account.pendingTrades || 0} (${decimal(account.pendingLots)})`;
  if (key === "lastRefresh") return formatDate(account.lastRefresh);
  return account[key] ?? "";
}

function filteredAccounts() {
  const term = state.search.trim().toLowerCase();
  const filtered = term
    ? state.accounts.filter((account) => {
        return [account.name, account.login, account.app, account.server, account.status, account.lastError].some((value) =>
          String(value || "").toLowerCase().includes(term)
        );
      })
    : [...state.accounts];

  filtered.sort((left, right) => {
    const leftValue = left[state.sortKey] ?? "";
    const rightValue = right[state.sortKey] ?? "";
    const result =
      typeof leftValue === "number" && typeof rightValue === "number"
        ? leftValue - rightValue
        : String(leftValue).localeCompare(String(rightValue));
    return state.sortDirection === "asc" ? result : -result;
  });

  return filtered;
}

function renderHeader() {
  elements.accountsHeader.innerHTML = "";
  columns
    .filter((column) => state.visibleColumns.has(column.key))
    .forEach((column) => {
      const th = document.createElement("th");
      if (column.width) th.style.width = column.width;
      if (state.sortKey === column.key) th.classList.add("sorted");

      if (column.key === "status" || column.key === "actions") {
        th.textContent = column.label;
      } else {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = column.label;
        button.addEventListener("click", () => {
          if (state.sortKey === column.key) {
            state.sortDirection = state.sortDirection === "asc" ? "desc" : "asc";
          } else {
            state.sortKey = column.key;
            state.sortDirection = "asc";
          }
          render();
        });
        th.append(button);
      }

      elements.accountsHeader.append(th);
    });
}

function renderRows() {
  const filtered = filteredAccounts();
  const start = (state.page - 1) * state.pageSize;
  const rows = filtered.slice(start, start + state.pageSize);

  elements.accountsBody.innerHTML = "";

  if (!rows.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = state.visibleColumns.size;
    td.className = "empty-row";
    td.textContent = "No accounts connected yet. Add an MT5 investor account to start pulling live data.";
    tr.append(td);
    elements.accountsBody.append(tr);
  }

  rows.forEach((account) => {
    const tr = document.createElement("tr");
    if (account.lastError) tr.title = account.lastError;

    columns
      .filter((column) => state.visibleColumns.has(column.key))
      .forEach((column) => {
        const td = document.createElement("td");

        if (column.key === "actions") {
          const refresh = document.createElement("button");
          refresh.className = "row-action";
          refresh.type = "button";
          refresh.title = "Refresh account";
          refresh.textContent = "sync";
          refresh.addEventListener("click", () => refreshAccount(account.id));

          const remove = document.createElement("button");
          remove.className = "row-action danger";
          remove.type = "button";
          remove.title = "Remove account";
          remove.textContent = "del";
          remove.addEventListener("click", () => removeAccount(account.id));
          td.append(refresh, remove);
        } else {
          td.textContent = getCellValue(account, column.key);
          if (column.key === "status") td.className = `status-cell ${account.status}`;
          if (["day", "week", "month", "total"].includes(column.key)) {
            td.classList.toggle("positive", Number(account[column.key] || 0) >= 0);
            td.classList.toggle("negative", Number(account[column.key] || 0) < 0);
          }
          if (column.key === "equityPercent" && Number(account.equityPercent || 0) >= 100) td.classList.add("positive");
        }

        tr.append(td);
      });

    elements.accountsBody.append(tr);
  });

  const end = filtered.length ? Math.min(start + rows.length, filtered.length) : 0;
  const first = filtered.length ? start + 1 : 0;
  elements.paginationSummary.textContent = `Showing ${first} to ${end} of ${filtered.length} entries`;
  elements.currentPage.textContent = String(state.page);
  elements.previousPage.disabled = state.page === 1;
  elements.nextPage.disabled = state.page >= Math.ceil(filtered.length / state.pageSize);
}

function renderMetrics() {
  const totals = state.accounts.reduce(
    (sum, account) => {
      sum.balance += Number(account.balance || 0);
      sum.equity += Number(account.equity || 0);
      sum.openLots += Number(account.openLots || 0);
      return sum;
    },
    { balance: 0, equity: 0, openLots: 0 }
  );

  elements.metricAccounts.textContent = String(state.accounts.length);
  elements.metricBalance.textContent = money(totals.balance);
  elements.metricEquity.textContent = money(totals.equity);
  elements.metricRisk.textContent = decimal(totals.openLots);
}

function renderColumnsMenu() {
  elements.columnsPopover.innerHTML = "";
  columns
    .filter((column) => column.label)
    .forEach((column) => {
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = state.visibleColumns.has(column.key);
      checkbox.disabled = column.required;
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) state.visibleColumns.add(column.key);
        else state.visibleColumns.delete(column.key);
        render();
      });
      label.append(checkbox, column.label);
      elements.columnsPopover.append(label);
    });
}

function renderSecondaryViews() {
  elements.tradesList.innerHTML = "";
  const trades = state.accounts.flatMap((account) =>
    (account.trades || []).map((trade) => ({ account: accountLabel(account), ...trade }))
  );

  if (!trades.length) {
    elements.tradesList.innerHTML = `<div class="empty-panel">No open trades loaded yet.</div>`;
  } else {
    trades.forEach((trade) => {
      const row = document.createElement("div");
      row.className = "trade-row";
      const account = document.createElement("strong");
      account.textContent = trade.account;
      row.append(account);
      appendCells(row, [trade.symbol || "-", sideLabel(trade), decimal(trade.volume)]);
      const profit = document.createElement("span");
      profit.className = profitValue(trade) >= 0 ? "positive" : "negative";
      profit.textContent = decimal(profitValue(trade));
      row.append(profit);
      elements.tradesList.append(row);
    });
  }

  elements.analysisCards.innerHTML = "";
  const weekValues = state.accounts.map((account) => Number(account.week || 0));
  const monthValues = state.accounts.map((account) => Number(account.month || 0));
  [
    ["Connected", state.accounts.filter((account) => account.status === "connected").length, ""],
    ["Best week", weekValues.length ? Math.max(...weekValues) : 0, "money"],
    ["Best month", monthValues.length ? Math.max(...monthValues) : 0, "money"],
    ["Total P/L", state.accounts.reduce((sum, account) => sum + Number(account.total || 0), 0), "money"],
  ].forEach(([label, value, type]) => {
    const card = document.createElement("article");
    card.className = "analysis-card";
    const display = type === "money" ? decimal(value) : value;
    card.innerHTML = `<span>${label}</span><strong class="${Number(value) >= 0 ? "positive" : "negative"}">${display}</strong>`;
    elements.analysisCards.append(card);
  });

  elements.historyList.innerHTML = "";
  const history = state.accounts.flatMap((account) =>
    (account.history || []).map((deal) => ({ account: accountLabel(account), ...deal }))
  );
  if (!history.length) {
    elements.historyList.innerHTML = `<div class="empty-panel">No closed deals loaded yet.</div>`;
  } else {
    history.slice(-100).reverse().forEach((deal) => {
      const row = document.createElement("div");
      row.className = "history-row";
      const account = document.createElement("strong");
      account.textContent = deal.account;
      row.append(account);
      appendCells(row, [formatDate(deal.timeDone || deal.time), deal.symbol || "-", sideLabel(deal), decimal(deal.volume)]);
      const profit = document.createElement("span");
      profit.className = profitValue(deal) >= 0 ? "positive" : "negative";
      profit.textContent = decimal(profitValue(deal));
      row.append(profit);
      elements.historyList.append(row);
    });
  }
}

function render() {
  const filtered = filteredAccounts();
  const pageCount = Math.max(1, Math.ceil(filtered.length / state.pageSize));
  state.page = Math.min(state.page, pageCount);
  renderMetrics();
  renderHeader();
  renderRows();
  renderColumnsMenu();
  renderSecondaryViews();
}

async function loadAccounts() {
  try {
    const body = await api("/api/accounts");
    state.accounts = body.accounts;
    render();
  } catch (error) {
    elements.systemStatus.textContent = error.message;
  }
}

async function refreshAll() {
  setBusy(true);
  try {
    const body = await api("/api/refresh", { method: "POST", body: "{}" });
    state.accounts = body.accounts;
    render();
  } catch (error) {
    elements.systemStatus.textContent = error.message;
  } finally {
    setBusy(false);
  }
}

async function refreshAccount(id) {
  setBusy(true);
  try {
    const body = await api(`/api/accounts/${encodeURIComponent(id)}/refresh`, { method: "POST", body: "{}" });
    state.accounts = state.accounts.map((account) => (account.id === id ? body.account : account));
    render();
  } catch (error) {
    elements.systemStatus.textContent = error.message;
  } finally {
    setBusy(false);
  }
}

async function removeAccount(id) {
  if (!confirm("Remove this account from the dashboard?")) return;
  await api(`/api/accounts/${encodeURIComponent(id)}`, { method: "DELETE" });
  state.accounts = state.accounts.filter((account) => account.id !== id);
  render();
}

document.querySelectorAll(".tab-button").forEach((button) => {
  button.addEventListener("click", () => {
    state.activeTab = button.dataset.tab;
    document.querySelectorAll(".tab-button").forEach((item) => item.classList.toggle("active", item === button));
    document.querySelectorAll(".tab-content").forEach((view) => {
      view.classList.toggle("active", view.id === `${state.activeTab}View`);
    });
  });
});

elements.pageSize.addEventListener("change", () => {
  state.pageSize = Number(elements.pageSize.value);
  state.page = 1;
  render();
});

elements.searchInput.addEventListener("input", () => {
  state.search = elements.searchInput.value;
  state.page = 1;
  render();
});

elements.previousPage.addEventListener("click", () => {
  state.page = Math.max(1, state.page - 1);
  renderRows();
});

elements.nextPage.addEventListener("click", () => {
  state.page += 1;
  renderRows();
});

elements.columnsButton.addEventListener("click", () => {
  const isOpen = !elements.columnsPopover.hidden;
  elements.columnsPopover.hidden = isOpen;
  elements.columnsButton.setAttribute("aria-expanded", String(!isOpen));
});

elements.refreshAllButton.addEventListener("click", refreshAll);

elements.addAccountButton.addEventListener("click", () => {
  elements.accountForm.reset();
  elements.accountDialog.showModal();
});

elements.accountForm.addEventListener("submit", async (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();

  const formData = new FormData(elements.accountForm);
  setBusy(true);
  try {
    const body = await api("/api/accounts", {
      method: "POST",
      body: JSON.stringify({
        name: formData.get("name"),
        login: formData.get("login"),
        server: formData.get("server"),
        app: formData.get("app"),
        terminalPath: formData.get("terminalPath"),
        investorPassword: formData.get("password"),
      }),
    });
    state.accounts.push(body.account);
    elements.accountDialog.close();
    render();
    await refreshAccount(body.account.id);
  } catch (error) {
    elements.systemStatus.textContent = error.message;
  } finally {
    setBusy(false);
  }
});

document.addEventListener("click", (event) => {
  if (!event.target.closest(".columns-menu")) {
    elements.columnsPopover.hidden = true;
    elements.columnsButton.setAttribute("aria-expanded", "false");
  }
});

loadAccounts();
