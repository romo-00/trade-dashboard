const http = require("http");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const { spawn } = require("child_process");

const root = path.resolve(__dirname);
const dataDir = path.join(root, "data");
const accountFile = path.join(dataDir, "accounts.json");
const port = Number(process.argv[2] || 8000);

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function jsonResponse(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(body));
}

function textResponse(response, status, body, contentType = "text/plain; charset=utf-8") {
  response.writeHead(status, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
  });
  response.end(body);
}

async function ensureStore() {
  await fsp.mkdir(dataDir, { recursive: true });
  try {
    await fsp.access(accountFile);
  } catch {
    await fsp.writeFile(accountFile, "[]\n", "utf8");
  }
}

async function readAccounts() {
  await ensureStore();
  const raw = await fsp.readFile(accountFile, "utf8");
  return JSON.parse(raw || "[]");
}

async function writeAccounts(accounts) {
  await ensureStore();
  await fsp.writeFile(accountFile, `${JSON.stringify(accounts, null, 2)}\n`, "utf8");
}

function publicAccount(account) {
  const { investorPassword, ...safe } = account;
  return {
    ...safe,
    investorPasswordSet: Boolean(investorPassword),
  };
}

function normalizeAccount(input) {
  const login = String(input.login || "").trim();
  const name = String(input.name || "").trim();
  const server = String(input.server || "").trim();
  const investorPassword = String(input.investorPassword || "").trim();
  const app = String(input.app || "MT5").trim().toUpperCase();
  const terminalPath = String(input.terminalPath || "").trim();

  if (!name) throw new Error("Account name is required.");
  if (!login) throw new Error("Login is required.");
  if (!server) throw new Error("Server is required.");
  if (!investorPassword) throw new Error("Investor password is required.");
  if (app !== "MT5") throw new Error("Only MT5 live refresh is supported by this bridge right now.");

  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    name,
    login,
    server,
    app,
    terminalPath,
    investorPassword,
    status: "saved",
    lastError: "",
    lastRefresh: "",
    balance: 0,
    equity: 0,
    equityPercent: 0,
    openLots: 0,
    openTrades: 0,
    pendingLots: 0,
    pendingTrades: 0,
    day: 0,
    week: 0,
    month: 0,
    total: 0,
    trades: [],
    history: [],
  };
}

async function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error("Request body is too large."));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON body."));
      }
    });
    request.on("error", reject);
  });
}

function bridgeCommandCandidates() {
  if (process.env.MT5_PYTHON) return [{ command: process.env.MT5_PYTHON, args: [] }];
  return [
    { command: "py", args: ["-3"] },
    { command: "python", args: [] },
  ];
}

function runBridge(account) {
  const payload = JSON.stringify({
    action: "snapshot",
    account: {
      login: Number(account.login),
      server: account.server,
      password: account.investorPassword,
      terminalPath: account.terminalPath || "",
    },
  });

  const candidates = bridgeCommandCandidates();
  let index = 0;

  return new Promise((resolve, reject) => {
    function attempt(lastError) {
      const candidate = candidates[index];
      if (!candidate) {
        reject(lastError || new Error("Python is not installed or not on PATH."));
        return;
      }
      index += 1;

      const child = spawn(candidate.command, [...candidate.args, path.join(root, "mt5_bridge.py")], {
        cwd: root,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      child.on("error", (error) => {
        attempt(error);
      });
      child.on("close", (code) => {
        if (code !== 0) {
          attempt(new Error(stderr.trim() || `MT5 bridge exited with code ${code}.`));
          return;
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error(stdout.trim() || "MT5 bridge returned invalid JSON."));
        }
      });

      child.stdin.end(payload);
    }

    attempt();
  });
}

async function refreshAccount(account) {
  if (account.app !== "MT5") {
    return { ...account, status: "error", lastError: "Only MT5 refresh is currently implemented." };
  }

  try {
    const snapshot = await runBridge(account);
    return {
      ...account,
      status: "connected",
      lastError: "",
      lastRefresh: new Date().toISOString(),
      balance: Number(snapshot.balance || 0),
      equity: Number(snapshot.equity || 0),
      equityPercent: Number(snapshot.equityPercent || 0),
      openLots: Number(snapshot.openLots || 0),
      openTrades: Number(snapshot.openTrades || 0),
      pendingLots: Number(snapshot.pendingLots || 0),
      pendingTrades: Number(snapshot.pendingTrades || 0),
      day: Number(snapshot.day || 0),
      week: Number(snapshot.week || 0),
      month: Number(snapshot.month || 0),
      total: Number(snapshot.total || 0),
      trades: Array.isArray(snapshot.trades) ? snapshot.trades : [],
      history: Array.isArray(snapshot.history) ? snapshot.history : [],
    };
  } catch (error) {
    return {
      ...account,
      status: "error",
      lastError: error.message,
      lastRefresh: new Date().toISOString(),
    };
  }
}

async function handleApi(request, response, url) {
  try {
    if (request.method === "GET" && url.pathname === "/api/status") {
      jsonResponse(response, 200, {
        app: "MT5 Account Dashboard",
        bridge: "mt5_bridge.py",
        python: bridgeCommandCandidates().map((item) => [item.command, ...item.args].join(" ")),
      });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/accounts") {
      const accounts = await readAccounts();
      jsonResponse(response, 200, { accounts: accounts.map(publicAccount) });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/accounts") {
      const body = await readBody(request);
      const accounts = await readAccounts();
      const account = normalizeAccount(body);
      accounts.push(account);
      await writeAccounts(accounts);
      jsonResponse(response, 201, { account: publicAccount(account) });
      return;
    }

    const accountMatch = url.pathname.match(/^\/api\/accounts\/([^/]+)$/);
    if (request.method === "DELETE" && accountMatch) {
      const id = decodeURIComponent(accountMatch[1]);
      const accounts = await readAccounts();
      await writeAccounts(accounts.filter((account) => account.id !== id));
      jsonResponse(response, 200, { ok: true });
      return;
    }

    const refreshMatch = url.pathname.match(/^\/api\/accounts\/([^/]+)\/refresh$/);
    if (request.method === "POST" && refreshMatch) {
      const id = decodeURIComponent(refreshMatch[1]);
      const accounts = await readAccounts();
      const index = accounts.findIndex((account) => account.id === id);
      if (index === -1) {
        jsonResponse(response, 404, { error: "Account not found." });
        return;
      }
      accounts[index] = await refreshAccount(accounts[index]);
      await writeAccounts(accounts);
      jsonResponse(response, 200, { account: publicAccount(accounts[index]) });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/refresh") {
      const accounts = await readAccounts();
      const refreshed = [];
      for (const account of accounts) {
        refreshed.push(await refreshAccount(account));
      }
      await writeAccounts(refreshed);
      jsonResponse(response, 200, { accounts: refreshed.map(publicAccount) });
      return;
    }

    jsonResponse(response, 404, { error: "API route not found." });
  } catch (error) {
    jsonResponse(response, 400, { error: error.message });
  }
}

function serveStatic(request, response, url) {
  const requestedPath = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = path.resolve(path.join(root, requestedPath));
  const relativePath = path.relative(root, filePath);

  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    textResponse(response, 403, "Forbidden");
    return;
  }

  fs.readFile(filePath, (error, contents) => {
    if (error) {
      textResponse(response, 404, "Not found");
      return;
    }
    textResponse(response, 200, contents, types[path.extname(filePath)] || "application/octet-stream");
  });
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  if (url.pathname.startsWith("/api/")) {
    handleApi(request, response, url);
    return;
  }
  serveStatic(request, response, url);
});

ensureStore()
  .then(() => {
    server.listen(port, "127.0.0.1");
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
