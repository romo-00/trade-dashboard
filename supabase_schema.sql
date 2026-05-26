create table if not exists public.mt5_latest_snapshots (
  connector_id text not null,
  account_login text not null,
  account_name text not null,
  server text,
  app text default 'MT5',
  status text not null default 'connected',
  last_error text default '',
  refreshed_at timestamptz not null default now(),
  balance numeric default 0,
  equity numeric default 0,
  equity_percent numeric default 0,
  open_trades integer default 0,
  open_lots numeric default 0,
  pending_trades integer default 0,
  pending_lots numeric default 0,
  day_profit numeric default 0,
  week_profit numeric default 0,
  month_profit numeric default 0,
  total_profit numeric default 0,
  open_positions jsonb default '[]'::jsonb,
  primary key (connector_id, account_login)
);

create table if not exists public.mt5_history_deals (
  connector_id text not null,
  account_login text not null,
  account_name text not null,
  ticket text not null,
  time_done timestamptz,
  symbol text,
  side text,
  entry text,
  volume numeric default 0,
  price numeric default 0,
  profit numeric default 0,
  raw jsonb default '{}'::jsonb,
  primary key (connector_id, account_login, ticket)
);

alter table public.mt5_latest_snapshots enable row level security;
alter table public.mt5_history_deals enable row level security;

grant select, insert, update, delete on public.mt5_latest_snapshots to service_role;
grant select, insert, update, delete on public.mt5_history_deals to service_role;
