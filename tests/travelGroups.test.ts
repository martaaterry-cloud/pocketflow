import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { SpecialPeriod, Transaction, CashTransaction } from '../src/models/finance'
import { readTravelMeta, writeTravelMeta, travelExpenses } from '../src/utils/travelGroups'

test('trip links use existing movements across months without duplicating money', () => {
  const bank: Transaction[] = [
    {id:'stay',type:'expense',amount:247,accountId:'daily',description:'Stay',date:'2026-11-25',categoryId:'travel'},
    {id:'refund',type:'income',amount:123.5,accountId:'daily',description:'Refund',date:'2026-11-26',incomeKind:'reimbursement',parentExpenseId:'stay'},
    {id:'fuel',type:'expense',amount:50,accountId:'daily',description:'Fuel',date:'2026-12-03',categoryId:'transport'},
    {id:'adjust',type:'expense',amount:5,accountId:'daily',description:'Adjustment',date:'2026-12-03',specialType:'account_adjustment'},
    {id:'unrelated',type:'expense',amount:9,accountId:'daily',description:'Unrelated',date:'2026-12-03'}
  ]
  const cash: CashTransaction[] = [{id:'cash',type:'expense',amount:12,description:'Visit',date:'2026-12-05',categoryId:'leisure'}]
  const p: SpecialPeriod = {id:'trip',name:'Trip',startDate:'2026-12-02',endDate:'2026-12-07',type:'normal',note:writeTravelMeta(['bank:stay','bank:stay','bank:fuel','cash:cash','bank:adjust','bank:refund'])}
  const before=JSON.stringify({bank,cash})
  const result=travelExpenses(p,bank,cash,[])
  assert.equal(result.gross,309)
  assert.equal(result.reimbursements,123.5)
  assert.equal(result.net,185.5)
  assert.equal(result.months.get('2026-11'),123.5)
  assert.equal(result.months.get('2026-12'),62)
  assert.equal(result.rows.length,3)
  assert.equal(JSON.stringify({bank,cash}),before)
})
test('metadata preserves notes and ignores malformed or unrelated periods',()=>{
  const base: SpecialPeriod={id:'p',name:'Event',startDate:'2026-12-02',endDate:'2026-12-07',type:'normal'}
  assert.equal(readTravelMeta({...base,note:'ordinary note'}),null)
  assert.equal(readTravelMeta({...base,note:'PocketFlow:travel:v1:bad'}),null)
  assert.deepEqual(readTravelMeta({...base,note:writeTravelMeta(['bank:a','bank:a'],'note')}),{ids:['bank:a'],note:'note'})
})
