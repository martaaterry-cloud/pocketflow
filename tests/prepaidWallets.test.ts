import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Account, Transaction } from '../src/models/finance'
import { reconcileAccounts } from '../src/utils/balance'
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
