-- The existing composite account/transaction keys and RLS remain in force.
alter table public.accounts drop constraint if exists accounts_type_check;
alter table public.accounts add constraint accounts_type_check
  check (type in ('spending', 'savings', 'prepaid'));

-- Same signed ledger effects as src/utils/balance.ts.
create or replace function public.prepaid_ledger_balance(p_user uuid, p_account text, p_initial numeric)
returns numeric language sql volatile security invoker set search_path = '' as $$
  select round(p_initial + coalesce(sum(case
    when t.type = 'expense' and t.account_id = p_account
      and not (coalesce(t.is_shared, false) and coalesce(t.paid_by, 'user') = 'contact') then -t.amount
    when t.type = 'income' and t.account_id = p_account then t.amount
    when t.type = 'transfer' and t.account_id = p_account then -t.amount
    when t.type = 'transfer' and t.to_account_id = p_account then t.amount
    else 0 end), 0), 2)
  from public.transactions t
  where t.user_id = p_user and (t.account_id = p_account or t.to_account_id = p_account)
$$;

create or replace function public.guard_prepaid_ledger()
returns trigger language plpgsql volatile security invoker set search_path = '' as $$
declare
  owner_id uuid;
  affected text[] := array[]::text[];
  wallet record;
begin
  if tg_op <> 'INSERT' then
    owner_id := old.user_id;
    affected := array_append(array_append(affected, old.account_id), old.to_account_id);
  end if;
  if tg_op <> 'DELETE' then
    if owner_id is not null and owner_id <> new.user_id then
      raise exception 'Transaction owner cannot be changed' using errcode = '23514';
    end if;
    owner_id := new.user_id;
    affected := array_append(array_append(affected, new.account_id), new.to_account_id);
  end if;
  -- Lock in stable order. Write the row so repeatable-read writers also
  -- encounter a serialization conflict instead of checking a stale snapshot.
  for wallet in select a.id from public.accounts a
    where a.user_id = owner_id and a.id = any(affected) and a.type = 'prepaid'
    order by a.id for no key update
  loop
    update public.accounts a set updated_at = clock_timestamp()
      where a.user_id = owner_id and a.id = wallet.id;
    if exists (select 1 from public.accounts a where a.user_id = owner_id
       and a.id = wallet.id and public.prepaid_ledger_balance(a.user_id, a.id, a.initial_balance) < 0) then
      raise exception 'Saldo insuficiente en el monedero prepago' using errcode = '23514';
    end if;
  end loop;
  return null;
end
$$;

drop trigger if exists guard_prepaid_ledger on public.transactions;
create trigger guard_prepaid_ledger after insert or update or delete
on public.transactions for each row execute function public.guard_prepaid_ledger();

create or replace function public.guard_prepaid_account()
returns trigger language plpgsql volatile security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.type = 'prepaid' and new.type <> 'prepaid' then
      raise exception 'Cannot change prepaid account type' using errcode = '23514';
    end if;
  end if;
  if new.type = 'prepaid' and public.prepaid_ledger_balance(new.user_id, new.id, new.initial_balance) < 0 then
    raise exception 'Saldo insuficiente en el monedero prepago' using errcode = '23514';
  end if;
  return new;
end
$$;

drop trigger if exists guard_prepaid_account on public.accounts;
create trigger guard_prepaid_account before insert or update of initial_balance, type
on public.accounts for each row execute function public.guard_prepaid_account();
