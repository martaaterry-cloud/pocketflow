-- An operation ID is never reusable, even after its ledger row is deleted.
create table if not exists public.prepaid_operation_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_id text not null,
  created_at timestamptz not null default now(),
  primary key(user_id, operation_id)
);
alter table public.prepaid_operation_receipts enable row level security;
revoke all on public.prepaid_operation_receipts from public, anon, authenticated;
grant select, insert on public.prepaid_operation_receipts to authenticated;
drop policy if exists prepaid_receipts_read_own on public.prepaid_operation_receipts;
create policy prepaid_receipts_read_own on public.prepaid_operation_receipts for select to authenticated using ((select auth.uid())=user_id);
drop policy if exists prepaid_receipts_insert_own on public.prepaid_operation_receipts;
create policy prepaid_receipts_insert_own on public.prepaid_operation_receipts for insert to authenticated with check ((select auth.uid())=user_id);

create or replace function public.register_prepaid_operation_receipt()
returns trigger language plpgsql volatile security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    -- Do not let a stale offline client move wallet history back to an
    -- ordinary bank account or change its financial classification.
    if exists(select 1 from public.accounts a where a.user_id=old.user_id and a.type='prepaid' and a.id in (old.account_id, old.to_account_id)) and
      (new.id,new.user_id,new.type,new.amount,new.account_id,new.to_account_id,new.date,new.special_type,new.category_id,new.is_shared,new.paid_by)
      is distinct from
      (old.id,old.user_id,old.type,old.amount,old.account_id,old.to_account_id,old.date,old.special_type,old.category_id,old.is_shared,old.paid_by)
    then
      raise exception 'El movimiento prepago confirmado no se puede reclasificar; corrige con una operación nueva' using errcode='23514';
    end if;
    return new;
  end if;
  if exists(select 1 from public.accounts a where a.user_id=new.user_id and a.type='prepaid' and a.id in (new.account_id,new.to_account_id)) then
    if new.amount <> round(new.amount,2) or (new.type='transfer' and (new.to_account_id is null or new.account_id=new.to_account_id)) then
      raise exception 'Importe o transferencia prepago no válidos' using errcode='23514';
    end if;
    insert into public.prepaid_operation_receipts(user_id,operation_id) values(new.user_id,new.id)
    on conflict(user_id,operation_id) do nothing;
    if not found then
      raise exception 'La operación prepago ya fue procesada' using errcode='23514';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists register_prepaid_operation_receipt on public.transactions;
create trigger register_prepaid_operation_receipt after insert or update on public.transactions
for each row execute function public.register_prepaid_operation_receipt();
