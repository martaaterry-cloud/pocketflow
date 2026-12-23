-- Operator-only rollback. Never run as an application client.
-- On the same database connection, set pocketflow.rollback_user to the
-- verified target UUID and pocketflow.rollback_operation to the snapshot key.
-- This script refuses to run if any affected ledger record has changed since
-- the correction. Later movements must never be overwritten by a blind restore.
begin;
lock table public.accounts, public.transactions, public.quick_expense_shortcuts in share row exclusive mode;
alter table public.transactions disable trigger register_prepaid_operation_receipt;
do $$
declare
  uid uuid := nullif(current_setting('pocketflow.rollback_user',true),'')::uuid;
  op text := nullif(current_setting('pocketflow.rollback_operation',true),'');
  before_state jsonb;
  after_state jsonb;
begin
  if uid is null or op is null then raise exception 'Verified user and operation are required'; end if;
  select payload into strict before_state from pocketflow_maintenance.ledger_backups
    where user_id=uid and operation=op and payload_md5=md5(payload::text);
  select payload into strict after_state from pocketflow_maintenance.ledger_backups
    where user_id=uid and operation=op||'_applied' and payload_md5=md5(payload::text);
  if after_state->'accounts' is distinct from (select jsonb_agg(to_jsonb(a) order by a.id) from public.accounts a where a.user_id=uid)
    or after_state->'transactions' is distinct from (select jsonb_agg(to_jsonb(t) order by t.id) from public.transactions t where t.user_id=uid)
    or after_state->'quick_expense_shortcuts' is distinct from (select jsonb_agg(to_jsonb(s) order by s.id) from public.quick_expense_shortcuts s where s.user_id=uid)
  then raise exception 'Ledger changed after reconciliation; refusing blind rollback'; end if;

  -- Remove new expenses before removing the recharge, to keep the wallet valid.
  delete from public.transactions t where t.user_id=uid and t.type<>'transfer'
    and not exists(select 1 from jsonb_array_elements(before_state->'transactions') j where j->>'id'=t.id);
  update public.transactions t set account_id=o.account_id, to_account_id=o.to_account_id,
    amount=o.amount, date=o.date, description=o.description, note=o.note,
    expense_nature=o.expense_nature, special_type=o.special_type
  from jsonb_populate_recordset(null::public.transactions,before_state->'transactions') o
  where t.user_id=uid and o.user_id=uid and t.id=o.id
    and (t.account_id,t.to_account_id,t.amount,t.date,t.description,t.note,t.expense_nature,t.special_type)
      is distinct from (o.account_id,o.to_account_id,o.amount,o.date,o.description,o.note,o.expense_nature,o.special_type);
  delete from public.transactions t where t.user_id=uid and t.type='transfer'
    and not exists(select 1 from jsonb_array_elements(before_state->'transactions') j where j->>'id'=t.id);
  update public.quick_expense_shortcuts s set account_id=o.account_id
    from jsonb_populate_recordset(null::public.quick_expense_shortcuts,before_state->'quick_expense_shortcuts') o
    where s.user_id=uid and o.user_id=uid and s.id=o.id and s.account_id is distinct from o.account_id;
  delete from public.accounts a where a.user_id=uid
    and not exists(select 1 from jsonb_array_elements(before_state->'accounts') j where j->>'id'=a.id);
  update public.accounts a set name=o.name, initial_balance=o.initial_balance, type=o.type
    from jsonb_populate_recordset(null::public.accounts,before_state->'accounts') o
    where a.user_id=uid and o.user_id=uid and a.id=o.id
      and (a.name,a.initial_balance,a.type) is distinct from (o.name,o.initial_balance,o.type);
  if (select jsonb_agg(to_jsonb(a)-'updated_at' order by a.id) from public.accounts a where a.user_id=uid)
       is distinct from (select jsonb_agg(j-'updated_at' order by j->>'id') from jsonb_array_elements(before_state->'accounts') j)
    or (select jsonb_agg(to_jsonb(t)-'updated_at' order by t.id) from public.transactions t where t.user_id=uid)
       is distinct from (select jsonb_agg(j-'updated_at' order by j->>'id') from jsonb_array_elements(before_state->'transactions') j)
    or (select jsonb_agg(to_jsonb(s)-'updated_at' order by s.id) from public.quick_expense_shortcuts s where s.user_id=uid)
       is distinct from (select jsonb_agg(j-'updated_at' order by j->>'id') from jsonb_array_elements(before_state->'quick_expense_shortcuts') j)
  then raise exception 'Rollback verification failed'; end if;
end $$;
alter table public.transactions enable trigger register_prepaid_operation_receipt;
commit;
