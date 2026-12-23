import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Account, Transaction } from '../src/models/finance'
import { reconcileAccounts } from '../src/utils/balance'
import { selectGrossExpensesByPaymentMethod } from '../src/utils/sharedExpenseSelectors'
import { calculatePeriodStatistics } from '../src/utils/statisticsSelectors'
import { selectActualMonthlySavings } from '../src/utils/planSelectors'
import { readPendingPrepaid, stagePendingPrepaid, clearPendingPrepaid } from '../src/utils/prepaidPending'
import { selectSpendableBalance, selectSavingsBalance, selectTotalMoney } from '../src/utils/financeSelectors'

const accounts: Account[] = [
  { id: 'bank-a', name: 'Bank A', type: 'spending', initialBalance: 100 },
  { id: 'bank-b', name: 'Bank B', type: 'spending', initialBalance: 20 },
  { id: 'saving-a', name: 'Savings A', type: 'savings', initialBalance: 50 },
  { id: 'saving-b', name: 'Savings B', type: 'savings', initialBalance: 10 },
  { id: 'wallet', name: 'Wallet', type: 'prepaid', initialBalance: 7.5 },
]
const recharge: Transaction = { id: 'r', type: 'transfer', amount: 15, accountId: 'bank-a', toAccountId: 'wallet', description: 'Recharge', date: '2026-11-09', specialType: 'transfer' }
const session: Transaction = { id: 's', type: 'expense', amount: 1.5, accountId: 'wallet', description: 'Training', date: '2026-11-10' }
test('all physical accounts are counted once; prepaid is not spendable or savings', () => {
  const state = reconcileAccounts(accounts, [])
  assert.equal(selectSpendableBalance(state), 120)
  assert.equal(selectSavingsBalance(state), 60)
  assert.equal(selectTotalMoney(state), 187.5)
})
test('recharge moves funds without changing total wealth; session reduces wallet and wealth', () => {
  const charged = reconcileAccounts(accounts, [recharge])
  assert.equal(selectSpendableBalance(charged), 105)
  assert.equal(selectTotalMoney(charged), 187.5)
  assert.equal(charged.find(a => a.id === 'wallet')?.balance, 22.5)
  const trained = reconcileAccounts(accounts, [recharge, session])
  assert.equal(selectSpendableBalance(trained), 105)
  assert.equal(selectTotalMoney(trained), 186)
  assert.equal(trained.find(a => a.id === 'wallet')?.balance, 21)
})
test('savings transfer and interest affect total exactly as expected', () => {
  const transfer: Transaction = { ...recharge, id: 't', toAccountId: 'saving-b', amount: 10 }
  const interest: Transaction = { id: 'i', type: 'income', amount: 1.59, accountId: 'saving-b', date: '2026-12-01', description: 'Interest', incomeKind: 'income' }
  const saved = reconcileAccounts(accounts, [transfer])
  assert.equal(selectTotalMoney(saved), 187.5)
  const state = reconcileAccounts(accounts, [transfer, interest])
  assert.equal(selectSavingsBalance(state), 71.59)
  assert.equal(selectTotalMoney(state), 189.09)
})

test('transfers, reconciliation, and interest have separate economic classification', () => {
  const deposit: Transaction = { ...recharge, id: 'deposit', toAccountId: 'saving-b', amount: 10 }
  const internal: Transaction = { ...deposit, id: 'internal', accountId: 'saving-a', amount: 5 }
  const adjustment: Transaction = { ...session, id: 'adjustment', accountId: 'bank-a', amount: 4, specialType: 'account_adjustment' }
  const reclass: Transaction = { ...deposit, id: 'reclass', accountId: 'saving-b', toAccountId: 'bank-a', amount: 3, specialType: 'account_adjustment' }
  const interest: Transaction = { id: 'interest', type: 'income', amount: 1.59, accountId: 'saving-b', date: '2026-11-30', description: 'Interest', incomeKind: 'income' }
  const txs = [recharge, session, deposit, internal, adjustment, reclass, interest]
  const ref = new Date(2026, 10, 15)
  const stats = calculatePeriodStatistics(txs, [], 'month', ref, [], [], accounts)
  assert.equal(stats.expenses, 1.5)
  assert.equal(stats.netExpenses, 1.5)
  assert.equal(stats.realIncome, 1.59)
  assert.equal(stats.savingsTransferred, 10)
  assert.equal(selectActualMonthlySavings(txs, accounts, ref), 10)
})

test('offline retry keeps the original operation ID, date and amount without crossing users', () => {
  const map = new Map<string, string>()
  const storage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value) },
    removeItem: (key: string) => { map.delete(key) },
  }
  const { id: _id, ...input } = session
  const first = stagePendingPrepaid('user-a', input, storage, () => 'stable-id')
  const retry = stagePendingPrepaid('user-a', { ...input, date: '2026-11-12' }, storage, () => 'must-not-use')
  assert.deepEqual(retry, first)
  assert.equal(readPendingPrepaid('user-b', storage), null)
  assert.throws(() => stagePendingPrepaid('user-a', { ...input, amount: 3 }, storage))
  clearPendingPrepaid('user-a', 'another-id', storage)
  assert.equal(readPendingPrepaid('user-a', storage)?.id, 'stable-id')
  clearPendingPrepaid('user-a', 'stable-id', storage)
  assert.equal(readPendingPrepaid('user-a', storage), null)
  assert.throws(() => stagePendingPrepaid('user-a', { ...input, amount: 0.001 }, storage))
})

test('wallet consumption is visible but not charged to card or Bizum in gross breakdown', () => {
  const card: Transaction = { ...session, id: 'card', accountId: 'bank-a', amount: 10, paymentMethod: 'bank' }
  const breakdown = selectGrossExpensesByPaymentMethod([recharge, session, card], [], new Date(2026, 10, 15), 'month', 'bank', accounts)
  assert.equal(breakdown.total, 11.5)
  assert.equal(breakdown.bank, 10)
  assert.equal(breakdown.prepaid, 1.5)
  assert.equal(breakdown.items.find(i => i.id === session.id)?.paymentMethod, 'prepaid')
})


test('gym session dates preserve the chosen day across month boundaries and reject future/invalid dates', async () => {
  const { gymCalendarDay, gymSessionTimestamp } = await import('../src/utils/gymSessionDate')
  const now = new Date(2026, 11, 1, 0, 15)
  assert.equal(gymCalendarDay(now), '2026-12-01')
  assert.equal(gymCalendarDay(now, -1), '2026-11-30')
  assert.equal(gymSessionTimestamp('2026-11-30', now), '2026-11-30T12:00:00.000Z')
  assert.throws(() => gymSessionTimestamp('2026-12-02', now))
  assert.throws(() => gymSessionTimestamp('2026-11-31', now))
  assert.throws(() => gymSessionTimestamp('', now))
  const historical = { ...session, date: gymSessionTimestamp('2026-11-30', now) }
  assert.equal(calculatePeriodStatistics([historical], [], 'month', new Date(2026, 10, 30), [], [], accounts).expenses, 1.5)
  assert.equal(calculatePeriodStatistics([historical], [], 'month', now, [], [], accounts).expenses, 0)
})

test('pending gym session cannot silently be moved to another day on retry', () => {
  const map = new Map<string, string>()
  const storage = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value) }, removeItem: (key: string) => { map.delete(key) } }
  const { id: _id, ...input } = { ...session, accountId: 'gym-wallet', date: '2026-12-22T12:00:00.000Z' }
  const first = stagePendingPrepaid('user-a', input, storage, () => 'gym-stable')
  assert.deepEqual(stagePendingPrepaid('user-a', input, storage), first)
  assert.throws(() => stagePendingPrepaid('user-a', { ...input, date: '2026-12-23T12:00:00.000Z' }, storage))
  assert.equal(readPendingPrepaid('user-a', storage)?.date, input.date)
})
