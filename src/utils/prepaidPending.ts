import type { CreateTransactionInput, Transaction } from '../models/finance'

type PendingStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const keyFor = (userId: string) => 'pocketflow:prepaid-pending:' + userId

export function readPendingPrepaid(userId: string, storage: PendingStorage): Transaction | null {
  const raw = storage.getItem(keyFor(userId))
  if (!raw) return null
  const tx = JSON.parse(raw) as Transaction
  if (!tx.id || !tx.accountId || !Number.isFinite(tx.amount) || tx.amount <= 0 ||
      !['expense', 'transfer'].includes(tx.type)) throw new Error('Operación pendiente no válida; revisa la sincronización.')
  return tx
}

export function stagePendingPrepaid(
  userId: string, input: CreateTransactionInput, storage: PendingStorage,
  createId: () => string = () => crypto.randomUUID()
): Transaction {
  if (!userId || !Number.isFinite(input.amount) || input.amount <= 0 ||
      Math.abs(input.amount * 100 - Math.round(input.amount * 100)) > 0.000001 ||
      !['expense', 'transfer'].includes(input.type) || !input.accountId ||
      (input.type === 'transfer' && (!input.toAccountId || input.toAccountId === input.accountId))) {
    throw new Error('Operación del monedero no válida.')
  }
  const previous = readPendingPrepaid(userId, storage)
  if (previous) {
    if (previous.type !== input.type || previous.amount !== input.amount ||
        previous.accountId !== input.accountId || previous.toAccountId !== input.toAccountId ||
        previous.categoryId !== input.categoryId ||
        (input.type === 'expense' && input.accountId === 'gym-wallet' && previous.date.slice(0, 10) !== input.date.slice(0, 10))) {
      throw new Error('Hay una operación anterior pendiente. Repite la misma operación para confirmar su resultado.')
    }
    return previous
  }
  const tx: Transaction = { ...input, id: createId() }
  storage.setItem(keyFor(userId), JSON.stringify(tx))
  return tx
}

export function clearPendingPrepaid(userId: string, id: string, storage: PendingStorage): void {
  if (readPendingPrepaid(userId, storage)?.id === id) storage.removeItem(keyFor(userId))
}
