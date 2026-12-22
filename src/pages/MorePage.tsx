import type { PayrollState } from '../hooks/usePayroll'
import { useEffect, useState, useCallback } from 'react'
import type { ReturnTypeFinance } from '../types'
import { money } from '../utils/money'
import { AppIcon } from '../ui/icons'
import type { User } from '@supabase/supabase-js'
import { BackupPage } from './BackupPage'
import { PayrollPage } from './PayrollPage'
import { FutureExpensesPage } from './FutureExpensesPage'
import { TravelGroupsPage } from './TravelGroupsPage'
import { AccountsPage } from './AccountsPage'
import { BudgetsPage } from './BudgetsPage'
import { PlanFinancialPage } from './PlanFinancialPage'
import { RecurringPaymentsPage } from './RecurringPaymentsPage'
import { StatisticsPage } from './StatisticsPage'
import { ProfilePage } from './ProfilePage'
import { VariableEstimatesPage } from './VariableEstimatesPage'
import { ReceivablesPage } from './ReceivablesPage'
import { selectPendingDebtors } from '../utils/sharedExpenseSelectors'
import { recalculateRecurringNextDate, selectRecurringExpectedReimbursement, selectRecurringUserCashOutflow } from '../utils/financeSelectors'
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack'
import { getAppVersionString, getAppBuildString } from '../version'
import { scrollToTop } from '../utils/scroll'

import type { Transaction, CashTransaction } from '../models/finance'

import type { PwaUpdateCheckResult } from '../utils/pwaUpdate'

export type MoreSubView =
  | 'menu'
  | 'profile'
  | 'payroll'
  | 'accounts'
  | 'recurring'
  | 'variable_estimates'
  | 'future_expenses'
  | 'travel_groups'
  | 'receivables'
  | 'budgets'
  | 'statistics'
  | 'plan'
  | 'backup'

export function MorePage({
  finance,
  payroll,
  user,
  subView: controlledSubView,
  initialSubView = 'menu',
  onSubViewChange,
  onNavigateToSavings,
  onRecordReimbursement,
  onRecordPayablePayment,
  onSelectTransaction,
  onCheckForUpdate,
  onToast,
  onSignOut,
}: {
  finance: ReturnTypeFinance
  payroll: PayrollState
  user?: User | null
  subView?: MoreSubView
  initialSubView?: MoreSubView
  onSubViewChange?: (subView: MoreSubView) => void
  onNavigateToSavings?: () => void
  onRecordReimbursement?: (shareId: string) => void
  onRecordPayablePayment?: (shareId: string) => void
  onSelectTransaction?: (tx: Transaction | CashTransaction) => void
  onCheckForUpdate?: () => Promise<PwaUpdateCheckResult>
  onToast?: (message: string, type?: 'success' | 'error') => void
  onSignOut?: () => void
}) {
  const [internalSubView, setInternalSubView] = useState<MoreSubView>(controlledSubView ?? initialSubView)
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false)

  const handleCheckUpdate = useCallback(async () => {
    if (isCheckingUpdate) return
    setIsCheckingUpdate(true)
    try {
      if (onCheckForUpdate) {
        const result = await onCheckForUpdate()
        if (result === 'available') {
          onToast?.('Nueva versión encontrada. Actualizando…', 'success')
        } else if (result === 'problem') {
          onToast?.('Hay una versión nueva, pero Safari todavía no ha activado la actualización.', 'error')
        } else if (result === 'up-to-date') {
          onToast?.('Pocket Flow ya está actualizado.', 'success')
        } else if (result === 'error') {
          onToast?.('No se pudo comprobar la actualización.', 'error')
        }
      } else {
        onToast?.('Pocket Flow ya está actualizado.', 'success')
      }
    } catch {
      onToast?.('No se pudo comprobar la actualización.', 'error')
    } finally {
      setIsCheckingUpdate(false)
    }
  }, [isCheckingUpdate, onCheckForUpdate, onToast])

  const subView = controlledSubView !== undefined ? controlledSubView : internalSubView

  const setSubView = useCallback((next: MoreSubView) => {
    setInternalSubView(next)
    onSubViewChange?.(next)
    scrollToTop()
  }, [onSubViewChange])

  const isAdmin = finance.profile?.role === 'admin'

  const handleBackToMenu = useCallback(() => {
    setSubView('menu')
  }, [setSubView])

  // Hook global de Swipe Back desde el borde izquierdo en todas las subviews de Más
  useEdgeSwipeBack({
    onSwipeBack: handleBackToMenu,
    enabled: subView !== 'menu',
  })

  // Sincronizar si cambia controlledSubView o initialSubView
  useEffect(() => {
    if (controlledSubView !== undefined) {
      setInternalSubView(controlledSubView)
    } else if (initialSubView) {
      setInternalSubView(initialSubView)
    }
  }, [controlledSubView, initialSubView])

  // Resetear scroll siempre que cambie la subvista activa
  useEffect(() => {
    scrollToTop()
  }, [subView])

  if (subView === 'payroll') {
    return <PayrollPage onBack={handleBackToMenu} payroll={payroll} finance={finance} />
  }

  if (subView === 'profile') {
    return (
      <ProfilePage
        finance={finance}
        user={user ?? null}
        onBack={handleBackToMenu}
        onToast={onToast}
        onSignOut={onSignOut}
      />
    )
  }

  if (subView === 'backup') {
    return (
      <BackupPage
        finance={finance}
        onBack={handleBackToMenu}
        onToast={onToast ?? (() => {})}
      />
    )
  }

  if (subView === 'accounts') {
    return <AccountsPage finance={finance} onBack={handleBackToMenu} />
  }

  if (subView === 'recurring') {
    return <RecurringPaymentsPage finance={finance} onBack={handleBackToMenu} />
  }

  if (subView === 'travel_groups') {
    return <TravelGroupsPage finance={finance} onBack={handleBackToMenu} onSelectTransaction={onSelectTransaction} />
  }

  if (subView === 'future_expenses') {
    return <FutureExpensesPage finance={finance} onBack={handleBackToMenu} />
  }

  if (subView === 'variable_estimates') {
    return <VariableEstimatesPage finance={finance} onBack={handleBackToMenu} />
  }

  if (subView === 'receivables') {
    return (
      <ReceivablesPage
        finance={finance}
        onBack={handleBackToMenu}
        onRecordReimbursement={onRecordReimbursement ?? (() => {})}
        onRecordPayablePayment={onRecordPayablePayment}
      />
    )
  }

  if (subView === 'budgets') {
    return <BudgetsPage finance={finance} onBack={handleBackToMenu} />
  }

  if (subView === 'statistics') {
    return (
      <StatisticsPage
        finance={finance}
        onBack={handleBackToMenu}
        onSelectTransaction={onSelectTransaction}
      />
    )
  }

  if (subView === 'plan') {
    return (
      <PlanFinancialPage
        finance={finance}
        onBack={handleBackToMenu}
        onNavigateToRecurring={() => setSubView('recurring')}
        onNavigateToSavings={onNavigateToSavings}
      />
    )
  }

  const pendingDebtors = selectPendingDebtors(
    finance.expenseShares ?? [],
    finance.transactions ?? [],
    finance.cashTransactions ?? []
  )

  return (
    <main className="page">
      <header className="simple-header">
        <h1>Más</h1>
      </header>

      {/* Resumen de Próximos Pagos */}
      <section className="section">
        <div className="section-title">
          <h2>Próximos pagos comprometidos</h2>
          <span>{money(finance.totals.committedAmount)} pendientes</span>
        </div>
        {finance.totals.pendingRecurring?.length ? (
          <div className="transaction-list">
            {finance.totals.pendingRecurring.map((r) => (
              <div className="mini-row clickable" key={r.id} onClick={() => setSubView('recurring')}>
                <div>
                  <strong>{r.name}</strong>
                  <span>Próximo pago: {r.frequency === 'monthly' ? recalculateRecurringNextDate(r, finance.transactions) : r.nextDate}</span>
                  {selectRecurringExpectedReimbursement(r) > 0 && (
                    <span>Reembolso previsto: {money(selectRecurringExpectedReimbursement(r))}</span>
                  )}
                </div>
                <strong className="expense-amount">−{money(selectRecurringUserCashOutflow(r))}</strong>
              </div>
            ))}
          </div>
        ) : (
          <div className="transaction-list empty">
            <p className="muted">No tienes pagos comprometidos pendientes este mes.</p>
          </div>
        )}
      </section>

      {/* FINANZAS */}
      <section className="menu-group">
        <div className="menu-group-title">Finanzas</div>
        <div className="menu-card">
          <button type="button" onClick={() => setSubView('payroll')}>
            <span className="menu-icon"><AppIcon name="file-text" size={18} /></span>
            <div><strong>Nóminas</strong><small>Historial salarial y simulador de IRPF</small></div>
            <b className="chevron"><AppIcon name="chevron-right" size={16} /></b>
          </button>

          {/* Plan Financiero */}
          <button type="button" onClick={() => setSubView('plan')}>
            <span className="menu-icon">
              <AppIcon name="shield-check" size={18} />
            </span>
            <div>
              <strong>Plan financiero</strong>
              <small>Fondo de emergencia, reservas y estacionalidad</small>
            </div>
            <b className="chevron">
              <AppIcon name="chevron-right" size={16} />
            </b>
          </button>

          {/* Cuentas */}
          <button type="button" onClick={() => setSubView('accounts')}>
            <span className="menu-icon">
              <AppIcon name="credit-card" size={18} />
            </span>
            <div>
              <strong>Cuentas</strong>
              <small>Cuenta diaria, Ahorro y saldos derivados</small>
            </div>
            <b className="chevron">
              <AppIcon name="chevron-right" size={16} />
            </b>
          </button>

          {/* Ahorro */}
          <button
            type="button"
            onClick={() => {
              if (onNavigateToSavings) {
                onNavigateToSavings()
              }
            }}
          >
            <span className="menu-icon">
              <AppIcon name="piggy-bank" size={18} />
            </span>
            <div>
              <strong>Ahorro</strong>
              <small>
                Fondo de emergencia, metas y reservas · {money(finance.totals.savingsBalance)}
              </small>
            </div>
            <b className="chevron">
              <AppIcon name="chevron-right" size={16} />
            </b>
          </button>

          {/* Recurrentes */}
          <button type="button" onClick={() => setSubView('recurring')}>
            <span className="menu-icon">
              <AppIcon name="refresh-cw" size={18} />
            </span>
            <div>
              <strong>Recurrentes</strong>
              <small>
                Pagos e ingresos programados
              </small>
            </div>
            <b className="chevron">
              <AppIcon name="chevron-right" size={16} />
            </b>
          </button>

          <button type="button" onClick={() => setSubView('future_expenses')}>
            <span className="menu-icon"><AppIcon name="calendar-clock" size={18} /></span>
            <div><strong>Gastos futuros</strong><small>Pagos puntuales, fechas y previsiones</small></div>
            <b className="chevron"><AppIcon name="chevron-right" size={16}/></b>
          </button>

          <button type="button" onClick={() => setSubView('travel_groups')}>
            <span className="menu-icon"><AppIcon name="calendar-clock" size={18} /></span>
            <div><strong>Viajes y eventos</strong><small>Coste real e historial de experiencias</small></div>
            <b className="chevron"><AppIcon name="chevron-right" size={16} /></b>
          </button>

          {/* Gastos variables previstos */}
          <button type="button" onClick={() => setSubView('variable_estimates')}>
            <span className="menu-icon">
              <AppIcon name="activity" size={18} />
            </span>
            <div>
              <strong>Gastos variables previstos</strong>
              <small>
                {finance.variableExpenseEstimates?.length ?? 0} previstos · {money(finance.totals.variableEstimatesSummary?.totalEstimatedMonthly ?? 0)}/mes aprox.
              </small>
            </div>
            <b className="chevron">
              <AppIcon name="chevron-right" size={16} />
            </b>
          </button>

          {/* Cuentas compartidas: Por cobrar / Por pagar */}
          <button type="button" onClick={() => setSubView('receivables')}>
            <span className="menu-icon" style={{ background: 'rgba(124, 58, 237, 0.1)', color: '#7c3aed' }}>
              <AppIcon name="users" size={18} />
            </span>
            <div>
              <strong>Cuentas compartidas</strong>
              <small>
                {money(finance.totals.pendingReimbursements)} a cobrar
                {finance.totals.pendingPayables > 0 ? ` · ${money(finance.totals.pendingPayables)} a pagar` : ''}
              </small>
            </div>
            <b className="chevron">
              <AppIcon name="chevron-right" size={16} />
            </b>
          </button>

          {/* Presupuestos */}
          <button type="button" onClick={() => setSubView('budgets')}>
            <span className="menu-icon">
              <AppIcon name="target" size={18} />
            </span>
            <div>
              <strong>Presupuestos</strong>
              <small>
                {finance.budgets.length} límites por categoría · {finance.totals.budgetsSummary.overallUsagePercentage}% consumido
              </small>
            </div>
            <b className="chevron">
              <AppIcon name="chevron-right" size={16} />
            </b>
          </button>

          {/* Estadísticas */}
          <button type="button" onClick={() => setSubView('statistics')}>
            <span className="menu-icon">
              <AppIcon name="chart-pie" size={18} />
            </span>
            <div>
              <strong>Estadísticas</strong>
              <small>Día, semana, mes y año con comparativas</small>
            </div>
            <b className="chevron">
              <AppIcon name="chevron-right" size={16} />
            </b>
          </button>
        </div>
      </section>

      {/* CUENTA */}
      <section className="menu-group">
        <div className="menu-group-title">Cuenta</div>
        <div className="menu-card">
          {/* Perfil */}
          <button type="button" onClick={() => setSubView('profile')}>
            <span className="menu-icon">
              <AppIcon name="user" size={18} />
            </span>
            <div>
              <strong>Perfil</strong>
              <small>{finance.profile?.displayName ? finance.profile.displayName : 'Nombre y usuario'}</small>
            </div>
            <b className="chevron">
              <AppIcon name="chevron-right" size={16} />
            </b>
          </button>

          {/* Copias de seguridad */}
          <button type="button" onClick={() => setSubView('backup')}>
            <span className="menu-icon">
              <AppIcon name="cloud-upload" size={18} />
            </span>
            <div>
              <strong>Copias de seguridad</strong>
              <small>Copias en la nube y archivo JSON externo</small>
            </div>
            <b className="chevron">
              <AppIcon name="chevron-right" size={16} />
            </b>
          </button>
        </div>
      </section>

      {/* ACTUALIZACIÓN DE LA APLICACIÓN */}
      <section className="menu-group">
        <div className="menu-group-title">Aplicación</div>
        <div className="menu-card">
          <button
            type="button"
            className="check-update-btn"
            disabled={isCheckingUpdate}
            onClick={handleCheckUpdate}
          >
            <span className="menu-icon">
              <AppIcon
                name="refresh-cw"
                size={18}
                className={isCheckingUpdate ? 'spin-animation' : undefined}
              />
            </span>
            <div>
              <strong>Buscar actualización</strong>
              <small>
                {isCheckingUpdate
                  ? 'Buscando...'
                  : 'Comprueba si hay una nueva versión de Pocket Flow'}
              </small>
            </div>
            <b className="chevron">
              {isCheckingUpdate ? (
                <span className="checking-text" style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                  Buscando...
                </span>
              ) : (
                <AppIcon name="chevron-right" size={16} />
              )}
            </b>
          </button>
        </div>
      </section>

      {/* Identificación de Versión y Build */}
      <footer className="app-version-footer">
        <span className="app-version-text">{getAppVersionString()}</span>
        {isAdmin && <small className="app-build-text">{getAppBuildString()}</small>}
      </footer>
    </main>
  )
}
