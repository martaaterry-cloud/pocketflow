import type { SpecialPeriod, Transaction, CashTransaction, ExpenseShare } from '../models/finance'
import { selectEconomicExpenses } from './sharedExpenseSelectors'
import { roundMoney } from './economicClassification'

const prefix = 'PocketFlow:travel:v1:'
type TravelMeta = { ids: string[]; note: string }
export function readTravelMeta(period: SpecialPeriod): TravelMeta | null {
  if (!period.note?.startsWith(prefix)) return null
  try {
    const data = JSON.parse(period.note.slice(prefix.length))
    if (!Array.isArray(data.ids) || !data.ids.every((id: unknown) => typeof id === 'string')) return null
    return { ids: [...new Set<string>(data.ids)], note: typeof data.note === 'string' ? data.note : '' }
  } catch { return null }
}
export function writeTravelMeta(ids: string[], note = '') {
  return prefix + JSON.stringify({ ids: [...new Set(ids)], note })
}
export function travelExpenses(period: SpecialPeriod, bank: Transaction[], cash: CashTransaction[], shares: ExpenseShare[]) {
  const ids = new Set(readTravelMeta(period)?.ids ?? [])
  const rows = selectEconomicExpenses(bank, cash, shares).filter(e => ids.has(e.movement.source + ':' + e.movement.transaction.id))
  const gross = roundMoney(rows.reduce((sum, e) => sum + e.gross, 0))
  const net = roundMoney(rows.reduce((sum, e) => sum + e.net, 0))
  const categories = new Map<string, number>()
  const months = new Map<string, number>()
  for (const e of rows) {
    const t = e.movement.transaction
    const category = t.categoryId || 'other'
    const month = t.date.slice(0, 7)
    categories.set(category, roundMoney((categories.get(category) ?? 0) + e.net))
    months.set(month, roundMoney((months.get(month) ?? 0) + e.net))
  }
  return { rows, gross, net, reimbursements: roundMoney(gross - net), categories, months }
}
