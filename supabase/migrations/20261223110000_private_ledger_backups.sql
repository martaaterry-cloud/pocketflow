create schema if not exists pocketflow_maintenance;
revoke all on schema pocketflow_maintenance from public, anon, authenticated;
create table if not exists pocketflow_maintenance.ledger_backups (
  user_id uuid not null references auth.users(id) on delete cascade,
  operation text not null,
  created_at timestamptz not null default now(),
  payload jsonb not null,
  payload_md5 text not null check (payload_md5 = md5(payload::text)),
  primary key(user_id, operation)
);
alter table pocketflow_maintenance.ledger_backups enable row level security;
revoke all on table pocketflow_maintenance.ledger_backups from public, anon, authenticated;