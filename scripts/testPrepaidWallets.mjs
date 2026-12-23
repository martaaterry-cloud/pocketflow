import { readFileSync } from 'node:fs'
import { execFileSync, spawn } from 'node:child_process'
import assert from 'node:assert/strict'
const container = process.env.PAYROLL_TEST_CONTAINER
if (!container || !/^[a-zA-Z0-9_-]+$/.test(container)) throw new Error('Isolated PostgreSQL required')
const docker = ['--host=unix:///var/run/docker.sock', 'exec', '-i', container, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1']
const db = 'prepaid_wallet_test'
const run = (sql, database = db) => execFileSync('docker', [...docker, '-d', database], { input: sql, encoding: 'utf8' })
const migration = readFileSync(new URL('../supabase/migrations/20261222153000_prepaid_wallet_guard.sql', import.meta.url), 'utf8')
const receipts = readFileSync(new URL('../supabase/migrations/20261223113000_prepaid_operation_receipts.sql', import.meta.url), 'utf8')
run('create database prepaid_wallet_test;', 'postgres')
const userA = '00000000-0000-4000-8000-000000000001'
const userB = '00000000-0000-4000-8000-000000000002'
run(`
create schema auth;
create table auth.users(id uuid primary key);
insert into auth.users values ('${userA}'),('${userB}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
grant usage on schema auth,public to authenticated;
create table public.accounts(id text, user_id uuid, type text not null, initial_balance numeric not null, updated_at timestamptz, primary key(id,user_id));
create table public.transactions(id text, user_id uuid, type text not null, amount numeric check(amount>0), account_id text, to_account_id text, is_shared boolean, paid_by text, date timestamptz, special_type text, category_id text, primary key(id,user_id), foreign key(account_id,user_id) references accounts(id,user_id), foreign key(to_account_id,user_id) references accounts(id,user_id));
alter table public.accounts enable row level security;
alter table public.transactions enable row level security;
create policy own on public.accounts for all to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
create policy own on public.transactions for all to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
grant select,insert,update,delete on public.accounts,public.transactions to authenticated;
${migration}
${migration}
${receipts}
${receipts}
insert into accounts(id,user_id,type,initial_balance) values ('wallet','${userA}','prepaid',1.50),('wallet','${userB}','prepaid',9),('bank','${userA}','spending',15);
`)
const session = id => `insert into public.transactions(id,user_id,type,amount,account_id) values ('${id}','${userA}','expense',1.50,'wallet')`
const role = `set role authenticated; set request.jwt.claim.sub='${userA}';`
function concurrent(sql) {
  return new Promise((resolve,reject) => {
    const child = spawn('docker', [...docker, '-d', db])
    let output = ''
    child.stdout.on('data', x => output += x)
    child.stderr.on('data', x => output += x)
    child.on('error', reject)
    child.on('close', code => resolve({code,output}))
    child.stdin.end(sql)
  })
}
const outcomes = await Promise.all([concurrent(role + 'begin;' + session('one') + '; select pg_sleep(0.5); commit;'), concurrent(role + 'begin;' + session('two') + '; select pg_sleep(0.5); commit;')])
assert.equal(outcomes.filter(x=>x.code===0).length,1,JSON.stringify(outcomes))
assert.match(outcomes.find(x=>x.code!==0).output,/Saldo insuficiente/)
run(role + `
do $$ declare chosen text; begin
 select id into chosen from public.transactions where account_id='wallet';
 insert into public.transactions(id,user_id,type,amount,account_id) values(chosen,'${userA}','expense',1.50,'wallet') on conflict(id,user_id) do nothing;
 if (select count(*) from public.transactions) <> 1 then raise exception 'Replay duplicated'; end if;
 if exists(select 1 from public.accounts where user_id='${userB}') then raise exception 'RLS leak'; end if;
 begin
  insert into public.transactions(id,user_id,type,amount,account_id) values('foreign','${userB}','expense',1.50,'wallet');
  raise exception 'RLS bypass';
 exception when insufficient_privilege then null; end;
 begin
  update public.accounts set initial_balance=0 where id='wallet';
  raise exception 'Negative wallet accepted';
 exception when check_violation then null; end;
end $$;
insert into public.transactions(id,user_id,type,amount,account_id,to_account_id) values('recharge','${userA}','transfer',15,'bank','wallet');
${session('after-recharge')};
do $$ begin
 if public.prepaid_ledger_balance('${userA}','wallet',1.5) <> 13.5 then raise exception 'Incorrect balance'; end if;
 begin delete from public.transactions where id='recharge'; raise exception 'Negative wallet via delete'; exception when check_violation then null; end;
end $$;
`)
run(role + `
do $$ begin
  begin update public.transactions set account_id='bank' where id='after-recharge'; raise exception 'Stale client rewrote wallet history'; exception when check_violation then null; end;
  begin insert into public.transactions(id,user_id,type,amount,account_id) values('fraction','${userA}','expense',0.001,'wallet'); raise exception 'Sub-cent wallet expense accepted'; exception when check_violation then null; end;
  begin delete from public.prepaid_operation_receipts where operation_id='after-recharge'; raise exception 'Receipt delete accepted'; exception when insufficient_privilege then null; end;
  if exists(select 1 from public.prepaid_operation_receipts where user_id='${userB}') then raise exception 'Receipt RLS leak'; end if;
end $$;
delete from public.transactions where id='after-recharge';
do $$ begin
  begin ${session('after-recharge')}; raise exception 'Deleted operation replayed'; exception when check_violation then null; end;
  if exists(select 1 from public.transactions where id='after-recharge') then raise exception 'Deleted transaction resurrected'; end if;
end $$;
`)
console.log('PREPAID_OK: concurrent spend, durable replay, recharge, negative balance, stale updates and RLS')
