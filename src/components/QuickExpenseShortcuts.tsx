import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CreateTransactionInput, PaymentMethod, Transaction } from '../models/finance'
import type { ReturnTypeFinance } from '../types'
import { getSupabase } from '../services/supabase/supabaseClient'
import { fromDbTransaction, toDbTransaction } from '../services/supabase/supabaseSync'
import { AppIcon } from '../ui/icons'
import { money } from '../utils/money'
import { gymCalendarDay, gymSessionTimestamp } from '../utils/gymSessionDate'
import { readPendingPrepaid, stagePendingPrepaid, clearPendingPrepaid } from '../utils/prepaidPending'

type Shortcut = {
  id: string
  user_id: string
  name: string
  icon_key: string
  amount: number
  category_id: string
  payment_method: PaymentMethod
  account_id: string | null
  pinned: boolean
  position: number
}
const ICONS = [
  { key: 'dumbbell', label: 'Gimnasio' }, { key: 'coffee', label: 'Café' },
  { key: 'car', label: 'Coche' }, { key: 'shopping-basket', label: 'Compra' },
  { key: 'ticket', label: 'Ocio' }, { key: 'heart-pulse', label: 'Salud' },
  { key: 'shirt', label: 'Ropa' }, { key: 'gift', label: 'Regalos' },
  { key: 'plane', label: 'Viajes' }, { key: 'house', label: 'Hogar' },
  { key: 'laptop', label: 'Tecnología' }, { key: 'receipt', label: 'Otros' },
] as const
const LIMIT = 3
const amountValue = (value: string) => Number(value.replace(',', '.'))
const isGymShortcut = (item: Shortcut) => item.account_id === 'gym-wallet' || /gimnasio rafa/i.test(item.name)

export function QuickExpenseShortcuts({ finance }: { finance: ReturnTypeFinance }) {
  const userId = finance.userId
  const [items, setItems] = useState<Shortcut[]>([])
  const [menu, setMenu] = useState(false)
  const [managing, setManaging] = useState(false)
  const [active, setActive] = useState<Shortcut | null>(null)
  const [editing, setEditing] = useState<Shortcut | 'new' | null>(null)
  const [name, setName] = useState('')
  const [icon, setIcon] = useState<string>('receipt')
  const [amount, setAmount] = useState('1,50')
  const [categoryId, setCategoryId] = useState('')
  const [payment, setPayment] = useState<PaymentMethod>('bank')
  const [account, setAccount] = useState('')
  const [pinned, setPinned] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [rechargeAmount, setRechargeAmount] = useState('15')
  const [recharging, setRecharging] = useState(false)
  const [sessionDay, setSessionDay] = useState(() => gymCalendarDay())
  const [pendingOperation, setPendingOperation] = useState<Transaction | null>(null)
  const accounts = finance.accounts.filter(a => a.type === 'spending' || a.type === 'prepaid')
  const defaultAccount = accounts.find(a => a.id === 'daily' && a.type === 'spending')?.id ?? accounts.find(a => a.type === 'spending')?.id ?? ''
  const gymWallet = accounts.find(a => a.id === 'gym-wallet' && a.type === 'prepaid')
  const categoryName = (id: string) => finance.categories.find(c => c.id === id)?.name ?? 'Sin categoría'
  const paymentName = (method: PaymentMethod) => method === 'bank' ? 'Tarjeta' : method === 'bizum' ? 'Bizum' : 'Efectivo'
  const draftPreview = { name: name.trim() || 'Nuevo acceso', amount: amountValue(amount), icon, payment, categoryId }
  const ordered = useMemo(() => [...items].sort((a,b) => a.position - b.position), [items])
  const featured = ordered.filter(s => s.pinned).slice(0, LIMIT)

  useEffect(() => {
    setItems([])
    if (!userId) return
    const cacheKey = 'pocketflow:quick-shortcuts:' + userId
    try { const cached = JSON.parse(localStorage.getItem(cacheKey) || '[]') as Shortcut[]; if (Array.isArray(cached)) setItems(cached.filter(s => s.user_id === userId)) } catch { /* cache is optional */ }
    let live = true
    const client = getSupabase()
    const refresh = async () => {
      const { data, error } = await client.from('quick_expense_shortcuts').select('*').eq('user_id', userId).order('position')
      if (!live) return
      if (error) { setMessage('No se pudieron cargar los accesos.'); return }
      const next = (data ?? []) as Shortcut[]
      setItems(next)
      try { localStorage.setItem(cacheKey, JSON.stringify(next)) } catch { /* cache is optional */ }
    }
    void refresh()
    window.addEventListener('online', refresh)
    const channel = client.channel('quick-expense-shortcuts-' + userId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quick_expense_shortcuts', filter: 'user_id=eq.' + userId }, () => { void refresh() })
      .subscribe()
    return () => { live = false; window.removeEventListener('online', refresh); void client.removeChannel(channel) }
  }, [userId])

  const openEdit = (item: Shortcut | 'new') => {
    setEditing(item)
    setMenu(false)
    setName(item === 'new' ? '' : item.name)
    setIcon(item === 'new' ? 'receipt' : item.icon_key)
    setAmount(item === 'new' ? '1,50' : String(item.amount).replace('.', ','))
    setCategoryId(item === 'new' ? (finance.categories[0]?.id ?? 'other') : item.category_id)
    setPayment(item === 'new' ? 'bank' : item.payment_method)
    setAccount(item === 'new' ? defaultAccount : (item.account_id ?? defaultAccount))
    setPinned(item === 'new' ? featured.length < LIMIT : item.pinned)
    setMessage('')
  }
  const openRecord = (item: Shortcut) => {
    setActive(item); setMenu(false); setMessage(''); setRecharging(false); setRechargeAmount('15')
    setSessionDay(gymCalendarDay()); setPendingOperation(null)
    setAmount(String(item.amount).replace('.', ','))
    setPayment(item.payment_method)
    if (isGymShortcut(item)) {
      setAmount('1,50'); setPayment('bank'); setAccount('gym-wallet')
      if (!gymWallet) { setMessage('El monedero aún no está sincronizado.'); return }
      try {
        const pending = userId ? readPendingPrepaid(userId, localStorage) : null
        setPendingOperation(pending)
        if (pending?.type === 'expense' && pending.accountId === gymWallet.id) setSessionDay(pending.date.slice(0, 10))
        if (pending?.type === 'transfer' && pending.toAccountId === gymWallet.id) { setRecharging(true); setRechargeAmount(String(pending.amount).replace('.', ',')) }
        if (pending) setMessage('Hay una operación pendiente de confirmar: ' + pending.description + ' · ' + money(pending.amount))
      } catch { setMessage('No se pudo leer la operación pendiente.') }
      return
    }
    setAccount(item.account_id && accounts.some(a => a.id === item.account_id) ? item.account_id : defaultAccount)
  }
  const refresh = async () => {
    if (!userId) return
    const { data } = await getSupabase().from('quick_expense_shortcuts').select('*').eq('user_id', userId).order('position')
    if (data) { setItems(data as Shortcut[]); try { localStorage.setItem('pocketflow:quick-shortcuts:' + userId, JSON.stringify(data)) } catch { /* cache is optional */ } }
  }
  const save = async () => {
    const value = amountValue(amount)
    if (!userId || lock.current || !name.trim() || !Number.isFinite(value) || value <= 0 || !categoryId) { setMessage('Revisa nombre, importe y categoría.'); return }
    if (pinned && featured.length >= LIMIT && (editing === 'new' || (typeof editing === 'object' && editing !== null && !editing.pinned))) { setMessage('Solo puedes fijar tres accesos.'); return }
    lock.current = true; setBusy(true); setMessage('')
    try {
      const input = { name: name.trim(), icon_key: icon, amount: value, category_id: categoryId, payment_method: payment, account_id: payment === 'cash' ? null : account || defaultAccount, pinned, position: editing === 'new' ? ordered.length : (editing as Shortcut).position }
      const client = getSupabase()
      const result = editing === 'new'
        ? await client.from('quick_expense_shortcuts').insert({ ...input, user_id: userId })
        : await client.from('quick_expense_shortcuts').update(input).eq('id', (editing as Shortcut).id).eq('user_id', userId)
      if (result.error) throw result.error
      await refresh(); setEditing(null)
    } catch { setMessage('No se ha podido guardar el acceso.'); }
    finally { lock.current = false; setBusy(false) }
  }
  const remove = async (item: Shortcut) => {
    if (!userId || lock.current || !window.confirm('¿Eliminar este acceso? Tus gastos registrados se conservan.')) return
    lock.current = true; setBusy(true)
    try {
      const { error } = await getSupabase().from('quick_expense_shortcuts').delete().eq('id', item.id).eq('user_id', userId)
      if (error) throw error
      await refresh(); setEditing(null)
    } catch { setMessage('No se ha podido eliminar el acceso.') }
    finally { lock.current = false; setBusy(false) }
  }
  // Wallet operations are not applied optimistically. A disconnected device
  // cannot reserve shared balance; retry the same durable transaction ID.
  const submitPrepaid = async (input: CreateTransactionInput) => {
    if (!userId) throw new Error('Inicia sesión para utilizar el monedero.')
    const tx = stagePendingPrepaid(userId, input, localStorage)
    setPendingOperation(tx)
    if (!navigator.onLine) throw new Error('Operación guardada como pendiente en este dispositivo. Vuelve a pulsar la misma operación al recuperar la conexión. El saldo no cambia hasta confirmarla.')
    const client = getSupabase()
    const { error } = await client.from('transactions').upsert(toDbTransaction(tx, userId), { onConflict: 'id,user_id', ignoreDuplicates: true })
    if (error) {
      // A constraint violation is a definitive rejection. Network uncertainty
      // must retain the ID so a later retry cannot charge twice.
      if (error.code === '23514') {
        clearPendingPrepaid(userId, tx.id, localStorage); setPendingOperation(null)
        throw new Error('Saldo insuficiente o movimiento no permitido. Comprueba el saldo actualizado.')
      }
      throw new Error('No se pudo confirmar. Reintenta la misma operación con conexión.')
    }
    const { data, error: readError } = await client.from('transactions').select('*').eq('id', tx.id).eq('user_id', userId).single()
    if (readError || !data) throw new Error('Confirmación pendiente. Reintenta la misma operación.')
    finance.applyRemoteInsertTransaction(fromDbTransaction(data))
    clearPendingPrepaid(userId, tx.id, localStorage); setPendingOperation(null)
  }
  const record = async () => {
    if (!active || lock.current) return
    const isGym = isGymShortcut(active)
    if (isGym && !gymWallet) { setMessage('El monedero aún no está sincronizado.'); return }
    const value = isGym ? 1.5 : amountValue(amount)
    if (!Number.isFinite(value) || value <= 0 || Math.abs(value * 100 - Math.round(value * 100)) > 0.000001) { setMessage('Introduce un importe válido con dos decimales como máximo.'); return }
    const target = isGym ? gymWallet?.id : account
    const prepaid = accounts.find(a => a.id === target && a.type === 'prepaid')
    if ((isGym || payment !== 'cash') && !target) { setMessage('Selecciona una cuenta.'); return }
    lock.current = true; setBusy(true); setMessage('')
    try {
      const common = { type: 'expense' as const, amount: value, description: active.name, date: isGym ? gymSessionTimestamp(sessionDay) : new Date().toISOString(), categoryId: isGym ? 'sport' : active.category_id, paymentMethod: isGym ? 'bank' as const : payment }
      if (target && prepaid && (isGym || payment !== 'cash')) {
        await submitPrepaid({ ...common, accountId: target, expenseNature: 'variable' })
      } else if (payment === 'cash') finance.addCashTransaction(common)
      else finance.addTransaction({ ...common, accountId: target ?? '', expenseNature: 'variable' })
      setActive(null)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se ha podido registrar el gasto.') }
    finally { lock.current = false; setBusy(false) }
  }
  const recharge = async () => {
    if (!gymWallet || !defaultAccount || lock.current) return
    const value = amountValue(rechargeAmount)
    if (!Number.isFinite(value) || value <= 0 || Math.abs(value * 100 - Math.round(value * 100)) > 0.000001) { setMessage('Introduce un importe válido con dos decimales como máximo.'); return }
    lock.current = true; setBusy(true); setMessage('')
    try {
      const pending = userId ? readPendingPrepaid(userId, localStorage) : null
      if (!pending && value > (accounts.find(a => a.id === defaultAccount)?.balance ?? 0)) throw new Error('Saldo bancario insuficiente para recargar.')
      await submitPrepaid({ type: 'transfer', amount: value, accountId: defaultAccount, toAccountId: gymWallet.id, description: 'Recarga monedero gimnasio', date: new Date().toISOString(), specialType: 'transfer' })
      setRecharging(false)
      setMessage('Recarga confirmada.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'No se pudo confirmar la recarga.') }
    finally { lock.current = false; setBusy(false) }
  }
  const togglePin = async (item: Shortcut) => {
    if (!userId || busy) return
    if (!item.pinned && featured.length >= LIMIT) { setMessage('Solo puedes fijar tres accesos.'); return }
    setBusy(true)
    const { error } = await getSupabase().from('quick_expense_shortcuts').update({ pinned: !item.pinned }).eq('id', item.id).eq('user_id', userId)
    if (error) setMessage('No se pudo actualizar el acceso.')
    await refresh(); setBusy(false)
  }
  const gymActive = Boolean(active && isGymShortcut(active))
  const today = gymCalendarDay()
  const yesterday = gymCalendarDay(new Date(), -1)
  const gymBalance = gymWallet?.balance ?? 0
  const sessionsAvailable = Math.max(0, Math.floor(Math.round(gymBalance * 100) / 150))
  const existingSessions = finance.transactions.filter(t => t.type === 'expense' && t.accountId === gymWallet?.id && t.date.slice(0, 10) === sessionDay && t.specialType !== 'account_adjustment').length
  const gymPendingSession = pendingOperation?.type === 'expense' && pendingOperation.accountId === gymWallet?.id
  const gymPendingRecharge = pendingOperation?.type === 'transfer' && pendingOperation.toAccountId === gymWallet?.id
  return (
    <>
      <div className="quick-expense-bar" aria-label="Accesos rápidos personales">
        {featured.map(item => <button type="button" key={item.id} className="gym-quick-button" aria-label={'Registrar ' + item.name} title={item.name} onClick={() => openRecord(item)}><AppIcon name={item.icon_key} size={15}/></button>)}
        <button type="button" className="gym-quick-button" title="Mis accesos rápidos" aria-label="Abrir accesos rápidos" onClick={() => setMenu(true)}><AppIcon name="more-horizontal" size={17}/></button>
      </div>
      {menu && <div className="modal-backdrop" onClick={() => setMenu(false)}><div className="modal gym-register-modal shortcuts-modal" role="dialog" aria-modal="true" aria-labelledby="shortcuts-list-title" onClick={e => e.stopPropagation()}>
        <header className="modal-header shortcuts-modal-header">
          <div><h2 id="shortcuts-list-title">Mis accesos rápidos</h2><p>Hasta 3 visibles en Inicio. Los demás viven aquí.</p></div>
          <button type="button" className="close-button" aria-label="Cerrar" onClick={() => setMenu(false)}>✕</button>
        </header>
        <div className="gym-dialog-body shortcuts-modal-body">
          <div className="shortcuts-toolbar">
            <button type="button" className="shortcuts-ghost" onClick={() => setManaging(!managing)}><AppIcon name="sliders" size={15}/>{managing ? 'Terminar' : 'Organizar'}</button>
            <button type="button" className="shortcuts-new" onClick={() => openEdit('new')}><AppIcon name="plus" size={15}/> Nuevo</button>
          </div>
          {ordered.length === 0 && <div className="shortcuts-empty"><AppIcon name="receipt" size={27}/><strong>Aún no tienes accesos rápidos</strong><span>Crea uno para registrar tus gastos habituales en segundos.</span></div>}
          <div className="shortcuts-list">
            {ordered.map(item => <div key={item.id} className="shortcuts-row">
              <span className="shortcuts-row-icon"><AppIcon name={item.icon_key} size={19}/></span>
              <div className="shortcuts-row-info"><strong>{item.name}</strong><small>{money(item.amount)} · {paymentName(item.payment_method)} · {categoryName(item.category_id)}</small>{item.pinned && <span className="shortcuts-pinned"><AppIcon name="check" size={12}/> En Inicio</span>}</div>
              <div className="shortcuts-row-actions">{managing ? <>
                <button type="button" className="shortcuts-icon-action" disabled={busy} title={item.pinned ? 'Desfijar' : 'Mostrar en Inicio'} onClick={() => void togglePin(item)}><AppIcon name={item.pinned ? 'check' : 'plus'} size={16}/></button>
                <button type="button" className="shortcuts-ghost" onClick={() => openEdit(item)}>Editar</button>
              </> : <button type="button" className="shortcuts-register" onClick={() => openRecord(item)}>Registrar</button>}</div>
            </div>)}
          </div>
          {message && <p className="shortcuts-feedback" role="status">{message}</p>}
          <button type="button" className="primary-button shortcuts-bottom-add" onClick={() => openEdit('new')}><AppIcon name="plus" size={16}/> Crear acceso rápido</button>
        </div>
      </div></div>}
      {editing && <div className="modal-backdrop" onClick={() => setEditing(null)}><div className="modal gym-register-modal shortcuts-modal shortcuts-editor" role="dialog" aria-modal="true" aria-labelledby="shortcuts-editor-title" onClick={e => e.stopPropagation()}>
        <header className="modal-header shortcuts-modal-header"><div><h2 id="shortcuts-editor-title">{editing === 'new' ? 'Nuevo acceso rápido' : 'Editar acceso rápido'}</h2><p>Personaliza cómo registras tus gastos habituales.</p></div><button type="button" className="close-button" aria-label="Cerrar" onClick={() => setEditing(null)}>✕</button></header>
        <div className="shortcuts-editor-scroll">
          <div className="shortcuts-preview"><span className="shortcuts-preview-icon"><AppIcon name={draftPreview.icon} size={23}/></span><div><small>VISTA PREVIA</small><strong>{draftPreview.name}</strong><span>{Number.isFinite(draftPreview.amount) && draftPreview.amount > 0 ? money(draftPreview.amount) : '— €'} · {paymentName(draftPreview.payment)} · {categoryName(draftPreview.categoryId)}</span></div></div>
          <div className="shortcuts-fields">
            <label className="gym-account-field"><span>Nombre</span><input placeholder="Ej. Gimnasio Rafa" value={name} maxLength={80} onChange={e => setName(e.target.value)}/></label>
            <label className="gym-account-field"><span>Importe habitual (€)</span><input inputMode="decimal" placeholder="1,50" value={amount} onChange={e => setAmount(e.target.value)}/></label>
            <label className="gym-account-field"><span>Categoría</span><select value={categoryId} onChange={e => setCategoryId(e.target.value)}>{finance.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          </div>
          <fieldset className="shortcuts-icon-field"><legend>Elige un icono</legend><div className="shortcuts-icon-grid">{ICONS.map(choice => <button type="button" key={choice.key} className={icon === choice.key ? 'shortcuts-icon-choice selected' : 'shortcuts-icon-choice'} aria-label={choice.label} aria-pressed={icon === choice.key} onClick={() => setIcon(choice.key)}><AppIcon name={choice.key} size={21}/><span>{choice.label}</span></button>)}</div></fieldset>
          <fieldset className="gym-payment-methods"><legend>Pago habitual</legend><div className="gym-payment-options">{([['bank','Tarjeta'],['bizum','Bizum'],['cash','Efectivo']] as const).map(([method,label]) => <button type="button" key={method} className={payment===method?'gym-payment-option selected':'gym-payment-option'} aria-pressed={payment===method} onClick={() => setPayment(method)}>{label}</button>)}</div></fieldset>
          {payment !== 'cash' && <label className="gym-account-field"><span>Cuenta</span><select value={account} onChange={e => setAccount(e.target.value)}>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
          <label className="shortcuts-pin-toggle"><span><strong>Mostrar en Inicio</strong><small>Hasta 3 accesos visibles</small></span><input type="checkbox" checked={pinned} disabled={!pinned && featured.length >= LIMIT && (editing === 'new' || (editing !== null && typeof editing === 'object' && !editing.pinned))} onChange={e => setPinned(e.target.checked)}/></label>
          {message && <p role="alert" className="shortcuts-feedback">{message}</p>}
          {editing !== 'new' && <button type="button" className="shortcuts-delete" onClick={() => void remove(editing)}><AppIcon name="trash-2" size={15}/> Eliminar acceso</button>}
        </div>
        <div className="shortcuts-footer"><button type="button" className="gym-cancel-button" onClick={() => setEditing(null)}>Cancelar</button><button type="button" className="primary-button" disabled={busy} onClick={() => void save()}>Guardar acceso</button></div>
      </div></div>}
      {active && gymActive && createPortal(
        <div className="modal-backdrop gym-wallet-backdrop" onClick={() => { if (!lock.current) setActive(null) }}>
          <section className="modal gym-wallet-dialog" role="dialog" aria-modal="true" aria-labelledby="gym-wallet-title" onClick={e => e.stopPropagation()}>
            <header className="gym-wallet-header">
              <div className="gym-wallet-heading">
                <span className="gym-wallet-icon"><AppIcon name="dumbbell" size={22}/></span>
                <div><h2 id="gym-wallet-title">{active.name}</h2><p>Monedero prepago</p></div>
              </div>
              <button type="button" className="gym-wallet-close" aria-label="Cerrar" disabled={busy} onClick={() => setActive(null)}><AppIcon name="x" size={20}/></button>
            </header>
            <div className="gym-wallet-scroll">
              <div className="gym-wallet-balance">
                <div><span>Saldo del monedero</span><strong>{gymWallet ? money(gymBalance) : '—'}</strong></div>
                <div className="gym-wallet-count"><strong>{gymWallet ? sessionsAvailable : '—'}</strong><span>{sessionsAvailable === 1 ? 'sesión disponible' : 'sesiones disponibles'}</span></div>
              </div>
              {recharging ? <>
                <div className="gym-wallet-section-title"><h3>Recargar monedero</h3><span>Traspaso entre tus cuentas</span></div>
                <label className="gym-wallet-field"><span>Importe (€)</span><input inputMode="decimal" value={rechargeAmount} onChange={e => setRechargeAmount(e.target.value)} disabled={busy || Boolean(pendingOperation)} /></label>
                {!pendingOperation && <div className="gym-wallet-options" aria-label="Importes rápidos">{[15, 30].map(v => <button key={v} type="button" aria-pressed={amountValue(rechargeAmount) === v} disabled={busy} onClick={() => setRechargeAmount(String(v))}>{money(v)}</button>)}</div>}
                <p className="gym-wallet-note"><AppIcon name="wallet" size={16}/> Desde {accounts.find(a => a.id === defaultAccount)?.name ?? 'tu cuenta bancaria'}. No cuenta como gasto.</p>
              </> : <>
                <div className="gym-wallet-section-title"><h3>Registrar entrenamiento</h3><strong>1,50 €</strong></div>
                <label className="gym-wallet-field"><span>Fecha del entrenamiento</span><input type="date" aria-label="Fecha del entrenamiento" value={sessionDay} max={today} required disabled={busy || Boolean(pendingOperation)} onChange={e => setSessionDay(e.target.value)}/></label>
                <div className="gym-wallet-options" aria-label="Fecha rápida">
                  <button type="button" aria-pressed={sessionDay === today} disabled={busy || Boolean(pendingOperation)} onClick={() => setSessionDay(today)}>Hoy</button>
                  <button type="button" aria-pressed={sessionDay === yesterday} disabled={busy || Boolean(pendingOperation)} onClick={() => setSessionDay(yesterday)}>Ayer</button>
                </div>
                {existingSessions > 0 && !gymPendingSession && <p className="gym-wallet-note">Ya hay {existingSessions === 1 ? 'una sesión' : existingSessions + ' sesiones'} registrada{existingSessions === 1 ? '' : 's'} en esa fecha. Comprueba que no la estás duplicando.</p>}
                {!gymPendingSession && gymWallet && sessionsAvailable === 0 && <p className="gym-wallet-note">Saldo insuficiente. Recarga el monedero antes de registrar una sesión.</p>}
              </>}
              {message && <p role="status" className="gym-wallet-feedback">{message}</p>}
            </div>
            <footer className="gym-wallet-footer">
              {recharging ? <>
                <button type="button" className="primary-button gym-wallet-primary" disabled={busy || !defaultAccount || !gymWallet || (Boolean(pendingOperation) && !gymPendingRecharge)} onClick={() => void recharge()}>{busy ? 'Confirmando…' : 'Confirmar recarga'}</button>
                <button type="button" className="gym-wallet-secondary" disabled={busy || Boolean(pendingOperation)} onClick={() => { setRecharging(false); setMessage('') }}>Volver al entrenamiento</button>
              </> : <>
                <button type="button" className="primary-button gym-wallet-primary" disabled={busy || !gymWallet || !sessionDay || sessionDay > today || (!gymPendingSession && (sessionsAvailable === 0 || Boolean(pendingOperation)))} onClick={() => void record()}>{busy ? 'Confirmando…' : gymPendingSession ? 'Reintentar sesión pendiente' : 'Registrar sesión · 1,50 €'}</button>
                <button type="button" className="gym-wallet-secondary" disabled={busy || !gymWallet || Boolean(pendingOperation)} onClick={() => { setRecharging(true); setMessage('') }}><AppIcon name="plus" size={18}/> Recargar monedero</button>
              </>}
            </footer>
          </section>
        </div>, document.body
      )}
      {active && !gymActive && <div className="modal-backdrop" onClick={() => { if (!lock.current) setActive(null) }}><div className="modal gym-register-modal shortcuts-modal" role="dialog" aria-modal="true" aria-label={'Registrar ' + active.name} onClick={e => e.stopPropagation()}>
        <header className="modal-header shortcuts-modal-header"><div className="gym-dialog-heading"><span className="gym-dialog-icon"><AppIcon name={active.icon_key} size={19}/></span><div><h2>{active.name}</h2><p>Registrar gasto habitual</p></div></div><button type="button" className="close-button" aria-label="Cerrar" disabled={busy} onClick={() => setActive(null)}>✕</button></header>
        <div className="gym-dialog-body">
          <label className="gym-account-field"><span>Importe del gasto (€)</span><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)}/></label>
          <fieldset className="gym-payment-methods"><legend>Método de pago</legend><div className="gym-payment-options">{([['bank','Tarjeta'],['bizum','Bizum'],['cash','Efectivo']] as const).map(([method,label]) => <button type="button" key={method} className={payment===method?'gym-payment-option selected':'gym-payment-option'} aria-pressed={payment===method} onClick={() => setPayment(method)}>{label}</button>)}</div></fieldset>
          {payment !== 'cash' && <label className="gym-account-field"><span>Cuenta</span><select value={account} onChange={e=>setAccount(e.target.value)}>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
          {message && <p role="alert" className="shortcuts-feedback">{message}</p>}
          <div className="gym-dialog-actions"><button type="button" className="gym-cancel-button" disabled={busy} onClick={() => setActive(null)}>Cancelar</button><button type="button" className="primary-button" disabled={busy} onClick={() => void record()}>{busy ? 'Confirmando…' : 'Registrar gasto'}</button></div>
        </div>
      </div></div>}
    </>
  )
}
