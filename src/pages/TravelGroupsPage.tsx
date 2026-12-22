import { useState } from 'react'
import type { ReturnTypeFinance } from '../types'
import type { SpecialPeriod, Transaction, CashTransaction } from '../models/finance'
import { AppIcon } from '../ui/icons'
import { money } from '../utils/money'
import { readTravelMeta, writeTravelMeta, travelExpenses } from '../utils/travelGroups'
import { selectEconomicExpenses } from '../utils/sharedExpenseSelectors'

export function TravelGroupsPage({ finance, onBack, onSelectTransaction }: {
  finance: ReturnTypeFinance
  onBack: () => void
  onSelectTransaction?: (tx: Transaction | CashTransaction) => void
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [budget, setBudget] = useState('')
  const [note, setNote] = useState('')
  const [ids, setIds] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const periods = finance.specialPeriods ?? []
  const groups = periods.filter(p => !p.futureStatus && (readTravelMeta(p) || p.name.startsWith('Viaje a ')))
    .sort((a,b) => b.startDate.localeCompare(a.startDate))
  const all = selectEconomicExpenses(finance.transactions, finance.cashTransactions, finance.expenseShares)
  const keyOf = (e: typeof all[number]) => e.movement.source + ':' + e.movement.transaction.id
  const getMeta = (p: SpecialPeriod) => readTravelMeta(p) ?? { ids: [], note: p.note ?? '' }
  const open = (p?: SpecialPeriod) => {
    const meta = p ? getMeta(p) : { ids: [], note: '' }
    setEditing(p?.id ?? 'new'); setName(p?.name ?? ''); setStart(p?.startDate ?? '')
    setEnd(p?.endDate ?? ''); setBudget(p?.expectedExtraBudget == null ? '' : String(p.expectedExtraBudget))
    setNote(meta.note); setIds(meta.ids); setSearch(''); setError('')
  }
  const taken = new Set(groups.filter(p => p.id !== editing).flatMap(p => getMeta(p).ids))
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    const value = budget.trim().replace(',', '.')
    if (!name.trim() || !start || !end || start > end || (value && !/^\d+(\.\d{1,2})?$/.test(value))) {
      setError('Revisa el nombre, las fechas y el presupuesto.'); return
    }
    if (ids.some(id => taken.has(id))) { setError('Hay gastos ya vinculados a otro viaje.'); return }
    const data = { name: name.trim(), startDate: start, endDate: end,
      expectedExtraBudget: value ? Number(value) : null,
      type: 'normal' as const, note: writeTravelMeta(ids, note.trim()) }
    if (editing === 'new') finance.addSpecialPeriod(data)
    else if (editing) finance.updateSpecialPeriod(editing, data)
    setEditing(null)
  }
  const filtered = all.filter(e => !taken.has(keyOf(e))).filter(e => {
    const t = e.movement.transaction
    return ids.includes(keyOf(e)) || !search || (t.description + ' ' + t.date + ' ' + t.amount).toLowerCase().includes(search.toLowerCase())
  }).sort((a,b) => Number(ids.includes(keyOf(b))) - Number(ids.includes(keyOf(a))) || b.movement.transaction.date.localeCompare(a.movement.transaction.date))
  return <main className="page" style={{paddingBottom:110}}>
    <header className="simple-header">
      <button type="button" className="text-button back-button" onClick={onBack}><AppIcon name="chevron-left" size={16}/> Más</button>
      <h1>Viajes y eventos</h1>
    </header>
    <p className="muted">Agrupa gastos de distintas fechas sin cambiar su categoría ni duplicar movimientos.</p>
    {!editing && <button type="button" className="primary-button" onClick={() => open()}>+ Nuevo viaje o evento</button>}
    {editing && <form onSubmit={save} className="special-period-card" style={{display:'grid',gap:12,padding:16,marginTop:16}}>
      <h2>{editing === 'new' ? 'Nuevo viaje' : 'Editar viaje'}</h2>
      <label className="form-group">Nombre<input required value={name} onChange={e=>setName(e.target.value)}/></label>
      <label className="form-group">Inicio<input required type="date" value={start} onChange={e=>setStart(e.target.value)}/></label>
      <label className="form-group">Fin<input required type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label>
      <label className="form-group">Presupuesto opcional (€)<input inputMode="decimal" value={budget} onChange={e=>setBudget(e.target.value)}/></label>
      <label className="form-group">Notas<textarea value={note} onChange={e=>setNote(e.target.value)}/></label>
      <h3>Movimientos vinculados ({ids.length})</h3>
      <input aria-label="Buscar movimientos" placeholder="Buscar por concepto, fecha o importe" value={search} onChange={e=>setSearch(e.target.value)}/>
      <div style={{maxHeight:320,overflowY:'auto'}}>
        {filtered.map(e=>{ const t=e.movement.transaction; const key=keyOf(e); return <label key={key} style={{display:'flex',alignItems:'center',gap:10,padding:'10px 0'}}>
          <input type="checkbox" checked={ids.includes(key)} onChange={ev=>setIds(prev=>ev.target.checked ? [...new Set([...prev,key])] : prev.filter(id=>id!==key))}/>
          <span style={{flex:1}}>{t.description}<small className="muted" style={{display:'block'}}>{t.date.slice(0,10)} · {e.movement.source==='cash'?'Efectivo':'Banco'}</small></span><strong>{money(e.net)}</strong>
        </label>})}
      </div>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary-button">Guardar viaje</button>
      <button type="button" className="text-button" onClick={()=>setEditing(null)}>Cancelar</button>
    </form>}
    {!groups.length && <p className="muted">Todavía no tienes viajes registrados.</p>}
    {groups.map(p=>{
      const meta=getMeta(p)
      const summary=travelExpenses({...p,note:writeTravelMeta(meta.ids,meta.note)},finance.transactions,finance.cashTransactions,finance.expenseShares)
      return <section key={p.id} className="special-period-card" style={{padding:16,marginTop:16}}>
        <div style={{display:'flex',justifyContent:'space-between',gap:12,alignItems:'center'}}>
          <div><h2>{p.name}</h2><small className="muted">{p.startDate} – {p.endDate}</small></div>
          <button type="button" className="text-button" onClick={()=>open(p)}>Editar</button>
        </div>
        <div className="hero-card light" style={{margin:'12px 0'}}><small>Coste personal neto</small><h2>{money(summary.net)}</h2><small>{money(summary.gross)} pagados · {money(summary.reimbursements)} recuperados</small></div>
        {p.expectedExtraBudget != null && <p>Presupuesto: {money(p.expectedExtraBudget)} · Diferencia: {money(p.expectedExtraBudget-summary.net)}</p>}
        {meta.note && <p className="muted">{meta.note}</p>}
        <h3>Por categoría</h3>
        {[...summary.categories].sort((a,b)=>b[1]-a[1]).map(([id,n])=><div className="mini-row" key={id}><span>{finance.categories.find(c=>c.id===id)?.name ?? 'Otros'}</span><strong>{money(n)}</strong></div>)}
        <h3>Por mes de pago</h3>
        {[...summary.months].sort().map(([month,n])=><div className="mini-row" key={month}><span>{month}</span><strong>{money(n)}</strong></div>)}
        <details><summary>Movimientos ({summary.rows.length})</summary>
          {summary.rows.map(e=><button type="button" className="text-button" style={{display:'flex',width:'100%',justifyContent:'space-between',padding:'8px 0',textAlign:'left'}} key={keyOf(e)} onClick={()=>onSelectTransaction?.(e.movement.transaction)}><span>{e.movement.transaction.description}<small className="muted" style={{display:'block'}}>{e.movement.transaction.date.slice(0,10)}</small></span><strong>{money(e.net)}</strong></button>)}
        </details>
        {!summary.rows.length && <p className="muted">Vincula los gastos desde Editar.</p>}
        <button type="button" className="text-button" onClick={()=>{if(window.confirm('¿Eliminar el viaje? Se conservarán todos tus movimientos.')) {finance.deleteSpecialPeriod(p.id); if(editing===p.id)setEditing(null)}}}>Eliminar agrupación</button>
      </section>
    })}
  </main>
}
