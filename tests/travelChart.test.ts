import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Category, SpecialPeriod, Transaction } from '../src/models/finance'
import { writeTravelMeta } from '../src/utils/travelGroups'
import { selectTravelGroupedCategoryExpenses } from '../src/utils/travelChartSelectors'
import { selectEconomicCategoryExpenses } from '../src/utils/sharedExpenseSelectors'

const cats = [
  { id:'leisure', name:'Ocio', color:'#a78bfa' },
  { id:'transport', name:'Transporte', color:'#60a5fa' },
  { id:'health', name:'Salud', color:'#34d399' },
] as Category[]
const bank = [
  {id:'a',type:'expense',amount:40,accountId:'daily',date:'2026-12-06',categoryId:'leisure',description:'Cena Cantabria'},
  {id:'b',type:'expense',amount:25,accountId:'daily',date:'2026-12-07',categoryId:'transport',description:'Gasolina Cantabria'},
  {id:'c',type:'expense',amount:15,accountId:'daily',date:'2026-12-08',categoryId:'leisure',description:'Café normal'},
  {id:'d',type:'expense',amount:10,accountId:'daily',date:'2026-11-06',categoryId:'transport',description:'Otro mes'},
] as Transaction[]
const trip:SpecialPeriod = {
  id:'trip-cantabria', name:'Viaje a Cantabria', startDate:'2026-12-05', endDate:'2026-12-08',
  type:'normal', note:writeTravelMeta(['bank:a','bank:b','bank:d'])
}
const dec = new Date(2026,11,15)
test('agrupar Cantabria no cambia gasto neto total ni mezcla el mes anterior',()=>{
  const original=selectEconomicCategoryExpenses(bank,[],cats,dec,'month',[],'bank','net')
  const result=selectTravelGroupedCategoryExpenses(bank,[],[],cats,[trip],dec,'bank','net')
  assert.equal(result.total,80)
  assert.equal(result.items.reduce((s,i)=>s+i.amount,0),80)
  assert.equal(original.reduce((s,i)=>s+i.amount,0),80)
  assert.equal(result.items.find(i=>i.id==='travel:trip-cantabria')?.amount,65)
  assert.equal(result.items.find(i=>i.id==='leisure')?.amount,15)
  assert.equal(result.trips[0].categories.reduce((s,i)=>s+i.amount,0),65)
})
test('sin movimientos vinculados en el periodo no crea una falsa porción de viaje',()=>{
  const result=selectTravelGroupedCategoryExpenses(bank,[],[],cats,[{...trip,note:writeTravelMeta(['bank:d'])}],dec,'bank','gross')
  assert.equal(result.trips.length,0)
  assert.equal(result.total,80)
})
test('los movimientos duplicados en la lista de IDs solo cuentan una vez',()=>{
  const repeated={...trip,note:writeTravelMeta(['bank:a','bank:a','bank:b'])}
  const result=selectTravelGroupedCategoryExpenses(bank,[],[],cats,[repeated],dec,'bank','gross')
  assert.equal(result.total,80)
  assert.equal(result.trips[0].amount,65)
})
