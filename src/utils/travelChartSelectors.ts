import type { CashTransaction, Category, ExpenseShare, SpecialPeriod, Transaction } from '../models/finance'
import { selectEconomicExpenses, type NetCategoryExpense } from './sharedExpenseSelectors'
import { inEconomicMonth, inEconomicRange, roundMoney } from './economicClassification'
import { normalizeCategoryAlias } from './categoryNormalization'
import { readTravelMeta } from './travelGroups'
import type { EconomicSource } from './economicClassification'

export interface GroupedTravelChart {
  items: NetCategoryExpense[]
  trips: { id: string; name: string; amount: number; categories: NetCategoryExpense[] }[]
  total: number
}

/**
 * Vista alternativa de la rueda: un movimiento pertenece a UNA sola porción.
 * Los viajes usan únicamente IDs de movimientos previamente vinculados.
 * No modifica categorías, saldos, fechas ni el gasto económico real.
 */
export function selectTravelGroupedCategoryExpenses(
  bank: Transaction[], cash: CashTransaction[], shares: ExpenseShare[], categories: Category[],
  periods: SpecialPeriod[], referenceDate: Date, source: EconomicSource,
  mode: 'net' | 'gross', range?: { start: Date; end: Date }
): GroupedTravelChart {
  const relevant = selectEconomicExpenses(bank, cash, shares, source,
    date => range ? inEconomicRange(date, range) : inEconomicMonth(date, referenceDate))
  const trips = periods.filter(p => !p.futureStatus && (readTravelMeta(p) || p.name.startsWith('Viaje a ')))
    .map(p => ({ period:p, ids:readTravelMeta(p)?.ids ?? [] }))
    .filter(p => p.ids.length)
  const ownership = new Map<string,string>()
  for (const trip of trips) {
    for (const id of trip.ids) if (!ownership.has(id)) ownership.set(id,trip.period.id)
  }
  const ordinary = new Map<string,number>()
  const byTravel = new Map<string,{ total:number; categories:Map<string,number> }>()
  for (const entry of relevant) {
    const id = entry.movement.source + ':' + entry.movement.transaction.id
    const category = normalizeCategoryAlias(entry.movement.transaction.categoryId || 'other')
    const value = mode === 'gross' ? entry.gross : entry.net
    const travelId = ownership.get(id)
    if (!travelId) ordinary.set(category,roundMoney((ordinary.get(category) ?? 0)+value))
    else {
      const bucket = byTravel.get(travelId) ?? {total:0,categories:new Map<string,number>()}
      bucket.total=roundMoney(bucket.total+value)
      bucket.categories.set(category,roundMoney((bucket.categories.get(category)??0)+value))
      byTravel.set(travelId,bucket)
    }
  }
  const nameOf = (id:string) => {
    const cat=categories.find(c=>normalizeCategoryAlias(c.id)===id)
    return {name:id==='other'?'Otros':cat?.name || id,color:cat?.color||'#B9B9B9',icon:cat?.iconKey||cat?.icon||'ellipsis'}
  }
  const total=roundMoney(relevant.reduce((n,e)=>n+(mode==='gross'?e.gross:e.net),0))
  const item=(id:string,amount:number, tripName?:string):NetCategoryExpense => ({
    id,amount,name:tripName || nameOf(id).name,
    percentage:total>0?Math.round(amount/total*100):0,
    color:tripName?'#5D8FBA':nameOf(id).color,icon:tripName?'luggage':nameOf(id).icon
  })
  const resultTrips=trips.flatMap(({period})=>{
    const found=byTravel.get(period.id)
    if (!found || found.total<=0) return []
    const subtotal=found.total
    return [{id:'travel:'+period.id,name:period.name,amount:subtotal,categories:
      [...found.categories].filter(([,n])=>n>0).map(([id,n])=>({
        ...item(id,n),percentage:subtotal>0?Math.round(n/subtotal*100):0
      })).sort((a,b)=>b.amount-a.amount)}]
  })
  const items=[
    ...[...ordinary].filter(([,n])=>n>0).map(([id,n])=>item(id,n)),
    ...resultTrips.map(t=>item(t.id,t.amount,t.name))
  ].sort((a,b)=>b.amount-a.amount)
  return {items,trips:resultTrips,total}
}
