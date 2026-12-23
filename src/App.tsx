import { usePayroll } from './hooks/usePayroll'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import type { User } from '@supabase/supabase-js'
import { AddTransactionModal } from './components/AddTransactionModal'
import { DesktopSidebar } from './components/DesktopSidebar'
import { AdjustBalanceModal } from './components/AdjustBalanceModal'
import { CashWithdrawalLinkModal } from './components/CashWithdrawalLinkModal'
import { EditCashTransactionModal } from './components/EditCashTransactionModal'
import { QuickActionSheet } from './components/QuickActionSheet'
import { PayDebtModal } from './components/PayDebtModal'
import { SharedExpenseDetailModal } from './components/SharedExpenseDetailModal'
import type { CashTransaction, Transaction } from './models/finance'
import { money } from './utils/money'
import { selectCashBalance } from './utils/cashSelectors'
import { CalendarPage } from './pages/CalendarPage'
import { HomePage } from './pages/HomePage'
import { LoginPage } from './pages/LoginPage'
import { MorePage, type MoreSubView } from './pages/MorePage'
import { MovementsPage } from './pages/MovementsPage'
import { SavingsPage } from './pages/SavingsPage'
import { AppIcon } from './ui/icons'
import { useFinance } from './store/useFinance'
import { usePwaUpdate } from './hooks/usePwaUpdate'
import { PwaUpdateBanner } from './components/PwaUpdateBanner'
import { scrollToTop } from './utils/scroll'
import { cleanUrlQueryParams, createDeepLinkDeduplicator, parseShortcutUrl } from './utils/deepLink'
import { getSupabase } from './services/supabase/supabaseClient'
import { createCleanInitialState, fetchRemoteState, syncMissingDefaultCategories, uploadStateToSupabase } from './services/supabase/supabaseSync'
import { flushOfflineQueue, getPendingMutationsCount, subscribeOfflineQueue } from './services/supabase/offlineQueue'
import { ensureRealtimeConnection, initRealtimeSubscription, unsubscribeRealtime } from './services/supabase/supabaseRealtime'
import { performAutoBackupIfNeeded } from './services/supabase/cloudBackupService'

type Tab = 'home' | 'movements' | 'calendar' | 'savings' | 'more'
export type SyncStatus = 'connecting' | 'connected' | 'syncing' | 'up_to_date' | 'synced' | 'offline' | 'error'

export default function App() {
  const finance = useFinance()
  const { updateAvailable, isUpdating: isPwaUpdating, updateApp, checkForUpdate } = usePwaUpdate()
  const [tab, setTab] = useState<Tab>('home')
  const [moreSubView, setMoreSubView] = useState<MoreSubView>('menu')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null)
  const [pendingWithdrawalToLink, setPendingWithdrawalToLink] = useState<Transaction | null>(null)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  // Autenticación Supabase
  const [user, setUser] = useState<User | null>(null)
  const [authChecked, setAuthChecked] = useState(false)
  const payroll = usePayroll(user?.id ?? null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('connecting')
  const [pendingCount, setPendingCount] = useState<number>(0)
  const [isRealtimeConnected, setIsRealtimeConnected] = useState(false)
  const financeRef = useRef(finance)
  financeRef.current = finance

  const isInitialSyncInProgressRef = useRef(false)
  const isInitialSyncDoneRef = useRef(false)

  const deduplicatorRef = useRef(createDeepLinkDeduplicator(2500))

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type })
    setTimeout(() => setToast(null), 2500)
  }

  const handlePwaUpdate = async () => {
    const success = await updateApp()
    if (!success) {
      showToast('No se pudo completar la actualización. Inténtalo de nuevo.', 'error')
    }
  }

  // 1. Verificar sesión persistente de Supabase al arrancar
  useEffect(() => {
    const supabase = getSupabase()

    supabase.auth.getSession().then(({ data: { session } }) => {
      const initialUser = session?.user ?? null
      setUser(initialUser)
      if (!initialUser) {
        financeRef.current.resetSession()
      }
      setAuthChecked(true)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextUser = session?.user ?? null
      setUser(nextUser)
      if (!nextUser) {
        financeRef.current.resetSession()
      }
      setAuthChecked(true)
    })

    return () => {
      subscription.unsubscribe()
    }
  }, [])

  // Reset de marcas de sincronización al cambiar de usuario
  useEffect(() => {
    isInitialSyncDoneRef.current = false
    isInitialSyncInProgressRef.current = false
  }, [user?.id])

  // 2. Asociar usuario autenticado a las mutaciones locales de useFinance
  useEffect(() => {
    financeRef.current.setSyncUser(user?.id ?? null)
  }, [user?.id])

  // 2.1. Reflejar cambios de la cola offline de inmediato en el contador para el usuario activo
  useEffect(() => {
    setPendingCount(getPendingMutationsCount(user?.id ?? null))
    return subscribeOfflineQueue((count, qUserId) => {
      if (!qUserId || qUserId === user?.id) {
        setPendingCount(count)
      }
    })
  }, [user?.id])

  // 2.2. Conectar mutaciones locales de useFinance al badge de sincronización
  useEffect(() => {
    financeRef.current.setOnSyncStatusChange((status) => {
      setSyncStatus(status)
    })
    return () => {
      financeRef.current.setOnSyncStatusChange(null)
    }
  }, [])

  // 2.3. Transición suave: tras confirmar "Al día", pasar a "Conectado" tras breve intervalo
  useEffect(() => {
    if (syncStatus === 'up_to_date' || syncStatus === 'synced') {
      const timer = setTimeout(() => {
        setSyncStatus((prev) =>
          (prev === 'up_to_date' || prev === 'synced') && isRealtimeConnected ? 'connected' : prev
        )
      }, 2500)
      return () => clearTimeout(timer)
    }
  }, [syncStatus, isRealtimeConnected])

  // 3. Sincronización inicial determinista (solo una vez por sesión de usuario)
  // Bloquea ejecuciones concurrentes y solo corre cuando storageHydrated es true
  useEffect(() => {
    if (!user?.id || !authChecked || !finance.storageHydrated) return
    if (isInitialSyncInProgressRef.current || isInitialSyncDoneRef.current) return

    isInitialSyncInProgressRef.current = true
    setSyncStatus('syncing')
    const supabase = getSupabase()
    const userId = user.id

    const runInitialSync = async () => {
      try {
        // A. Vaciado de cola offline pendiente
        await flushOfflineQueue(supabase, userId)
        setPendingCount(getPendingMutationsCount())

        // B. Lectura de estado remoto validando cada consulta
        const remoteState = await fetchRemoteState(supabase, userId)

        if (remoteState) {
          // Asegurar que las categorías (incluyendo las nuevas como regalos o cuidado personal) existan en Supabase
          if (remoteState.categories?.length) {
            await syncMissingDefaultCategories(supabase, userId, remoteState.categories)
          }
          // La nube ya tiene datos de este usuario -> Fuente de verdad principal
          await financeRef.current.restoreState(remoteState)
        } else {
          // La nube está virgen para este usuario
          const localState = financeRef.current.getFullState()
          const hasRealData = localState.transactions.length > 0 &&
            !localState.transactions.every((t) => t.id.startsWith('tx-') || t.description === 'Mercadona')

          if (hasRealData) {
            // Migrar datos reales locales preexistentes una sola vez
            await uploadStateToSupabase(supabase, userId, localState)
          } else {
            // Usuario nuevo sin datos o solo con seed demo -> inicializar con estado limpio (0 movimientos ficticios)
            const clean = createCleanInitialState()
            await uploadStateToSupabase(supabase, userId, clean)
            await financeRef.current.restoreState(clean)
          }
        }

        isInitialSyncDoneRef.current = true
        // Al completar la reconciliación inicial confirmada, marcar "Al día"
        setSyncStatus('up_to_date')

        // Crear backup automático si corresponde (máx 1 cada 7 días, post-reconciliación)
        void performAutoBackupIfNeeded(
          supabase,
          userId,
          financeRef.current.getFullState(),
          typeof navigator !== 'undefined' ? navigator.onLine : true,
          true
        )
      } catch (err) {
        console.error('[Supabase] Error en sincronización inicial:', err)
        setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error')
      } finally {
        isInitialSyncInProgressRef.current = false
      }
    }

    void runInitialSync()
  }, [user?.id, authChecked, finance.storageHydrated, isRealtimeConnected])

  // 4. Suscripción Realtime PERMANENTE durante toda la sesión del usuario
  // DEPENDENCIAS ESTABLES: [user?.id]. Jamás se destruye por cambios de estado de finance!
  useEffect(() => {
    if (!user?.id) return
    const supabase = getSupabase()
    const userId = user.id

    initRealtimeSubscription(supabase, userId, {
      onStatusChange: (status) => {
        if (status === 'SUBSCRIBED') {
          setIsRealtimeConnected(true)
          setSyncStatus((prev) => (prev === 'connecting' ? 'connected' : prev))
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
          setIsRealtimeConnected(false)
          if (typeof navigator !== 'undefined' && navigator.onLine) {
            setSyncStatus('connecting')
          }
        }
      },
      onTransactionInsert: (tx) => {
        financeRef.current.applyRemoteInsertTransaction(tx)
        showToast(`+${tx.amount.toFixed(2)} € (${tx.description})`)
        setSyncStatus('up_to_date')
      },
      onTransactionUpdate: (tx) => {
        financeRef.current.applyRemoteUpdateTransaction(tx)
      },
      onTransactionDelete: (txId) => {
        financeRef.current.applyRemoteDeleteTransaction(txId)
      },
      onAccountUpdate: (acc) => {
        financeRef.current.applyRemoteUpdateAccount(acc)
      },
      onBudgetUpsert: (b) => {
        financeRef.current.applyRemoteUpsertBudget(b)
      },
      onBudgetDelete: (budgetId) => {
        financeRef.current.applyRemoteDeleteBudget(budgetId)
      },
      onGoalUpsert: (g) => {
        financeRef.current.applyRemoteUpsertGoal(g)
      },
      onGoalDelete: (goalId) => {
        financeRef.current.applyRemoteDeleteGoal(goalId)
      },
      onReserveUpsert: (r) => {
        financeRef.current.applyRemoteUpsertReserve(r)
      },
      onReserveDelete: (reserveId) => {
        financeRef.current.applyRemoteDeleteReserve(reserveId)
      },
      onRecurringUpsert: (rec) => {
        financeRef.current.applyRemoteUpsertRecurring(rec)
      },
      onRecurringDelete: (recId) => {
        financeRef.current.applyRemoteDeleteRecurring(recId)
      },
      onSpecialPeriodUpsert: (sp) => {
        financeRef.current.applyRemoteUpsertSpecialPeriod(sp)
      },
      onSpecialPeriodDelete: (periodId) => {
        financeRef.current.applyRemoteDeleteSpecialPeriod(periodId)
      },
      onPlanSettingsUpdate: (ps) => {
        financeRef.current.applyRemoteUpdatePlanSettings(ps)
      },
      onProfileUpdate: (p) => {
        financeRef.current.applyRemoteUpdateProfile(p)
      },
      onVariableExpenseEstimateUpsert: (est) => {
        financeRef.current.applyRemoteUpsertVariableExpenseEstimate(est)
      },
      onVariableExpenseEstimateDelete: (estId) => {
        financeRef.current.applyRemoteDeleteVariableExpenseEstimate(estId)
      },
      onSharedContactUpsert: (contact) => {
        financeRef.current.applyRemoteUpsertSharedContact(contact)
      },
      onSharedContactDelete: (contactId) => {
        financeRef.current.applyRemoteDeleteSharedContact(contactId)
      },
      onExpenseShareUpsert: (share) => {
        financeRef.current.applyRemoteUpsertExpenseShare(share)
      },
      onExpenseShareDelete: (shareId) => {
        financeRef.current.applyRemoteDeleteExpenseShare(shareId)
      },
      onCashTransactionInsert: (tx) => {
        financeRef.current.applyRemoteInsertCashTransaction(tx)
        setSyncStatus('up_to_date')
      },
      onCashTransactionUpdate: (tx) => {
        financeRef.current.applyRemoteUpdateCashTransaction(tx)
      },
      onCashTransactionDelete: (cashTxId) => {
        financeRef.current.applyRemoteDeleteCashTransaction(cashTxId)
      },
    })

    return () => {
      // Este cleanup SOLO se ejecuta cuando el usuario cierra sesión, cambia de usuario o se desmonta la App
      unsubscribeRealtime()
      setIsRealtimeConnected(false)
    }
  }, [user?.id])

  // 5. Conectividad de red (Online / Offline)
  useEffect(() => {
    if (!user?.id) return

    const handleOnline = async () => {
      setSyncStatus('syncing')
      try {
        const supabase = getSupabase()
        ensureRealtimeConnection(supabase, user.id)
        await flushOfflineQueue(supabase, user.id)
        setPendingCount(getPendingMutationsCount())

        // Reconciliación determinista al recuperar conexión
        const remote = await fetchRemoteState(supabase, user.id)
        if (remote) {
          await financeRef.current.restoreState(remote)
        }
        setSyncStatus('up_to_date')
      } catch (err) {
        console.warn('[Sync] Error al sincronizar tras reconexión:', err)
        setSyncStatus('error')
      }
    }

    const handleOffline = () => {
      setSyncStatus('offline')
      setPendingCount(getPendingMutationsCount())
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [user?.id])

  // 6. Recuperación en primer plano (iOS PWA / Resume / Focus)
  // Al volver de background: comprueba socket zombie, hace pull inmediato y reconcilia
  useEffect(() => {
    if (!user?.id) return

    const handleFocus = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible' && navigator.onLine) {
        setSyncStatus('syncing')
        try {
          const supabase = getSupabase()

          // A. Comprobar salud real del canal Realtime y reconectar si está muerto/zombie sin duplicar
          ensureRealtimeConnection(supabase, user.id)

          // B. Procesar cola offline si la había
          const count = getPendingMutationsCount()
          if (count > 0) {
            await flushOfflineQueue(supabase, user.id)
            setPendingCount(getPendingMutationsCount())
          }

          // C. Reconciliación incremental inmediata con pull cloud (recupera gastos del Atajo creados mientras dormía)
          const remote = await fetchRemoteState(supabase, user.id)
          if (remote) {
            await financeRef.current.restoreState(remote)
          }

          // D. Solo después de reconciliar con éxito marcar "Al día"
          setSyncStatus('up_to_date')
        } catch (err) {
          console.warn('[Supabase] Error en reconciliación de primer plano:', err)
          setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error')
        }
      }
    }

    document.addEventListener('visibilitychange', handleFocus)
    window.addEventListener('focus', handleFocus)
    return () => {
      document.removeEventListener('visibilitychange', handleFocus)
      window.removeEventListener('focus', handleFocus)
    }
  }, [user?.id])

  const processIncomingUrl = useCallback(
    (rawUrl: string, isWebQuery = false) => {
      if (!deduplicatorRef.current.shouldProcess(rawUrl)) {
        if (isWebQuery) cleanUrlQueryParams()
        return
      }

      const validCategoryIds = financeRef.current.categories.map((c) => c.id)
      const parsed = parseShortcutUrl(rawUrl, validCategoryIds)

      if (isWebQuery) {
        cleanUrlQueryParams()
      }

      if (!parsed.valid) {
        if (!isWebQuery || rawUrl.includes('action=expense')) {
          showToast('Enlace no válido', 'error')
        }
        return
      }

      financeRef.current.addTransaction({
        type: 'expense',
        amount: parsed.amount,
        description: parsed.description,
        categoryId: parsed.categoryId,
        accountId: 'daily',
        date: new Date().toISOString(),
      })

      setTab('home')
      showToast('Gasto añadido', 'success')
    },
    []
  )

  useEffect(() => {
    // 1. Procesa URL web si se abrió desde navegador / PWA con query params
    if (typeof window !== 'undefined' && window.location.search) {
      const search = window.location.search
      if (search.includes('action=expense') || search.includes('amount=')) {
        processIncomingUrl(window.location.href, true)
      }
    }

    // 2. Capacitor native appUrlOpen listener
    const listener = CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      processIncomingUrl(url, false)
    })

    return () => {
      void listener.then((h) => h.remove())
    }
  }, [processIncomingUrl])

  const [isActionSheetOpen, setIsActionSheetOpen] = useState(false)
  const [isAdjustBalanceModalOpen, setIsAdjustBalanceModalOpen] = useState(false)
  const [modalDefaultType, setModalDefaultType] = useState<'expense' | 'income' | 'transfer'>('expense')
  const [reimbursementShareId, setReimbursementShareId] = useState<string | undefined>(undefined)
  const [isPayDebtModalOpen, setIsPayDebtModalOpen] = useState(false)
  const [payDebtShareId, setPayDebtShareId] = useState<string | undefined>(undefined)
  const [selectedSharedTx, setSelectedSharedTx] = useState<Transaction | CashTransaction | null>(null)
  const [editingCashTx, setEditingCashTx] = useState<CashTransaction | null>(null)
  const [protectedTx, setProtectedTx] = useState<Transaction | null>(null)
  const ordinaryAccounts = useMemo(() => finance.accounts.filter(a => a.type !== 'prepaid'), [finance.accounts])

  const handleOpenAdd = () => {
    setIsActionSheetOpen(true)
  }

  const handleSelectTransaction = (tx: Transaction | CashTransaction) => {
    if ('accountId' in tx && (tx.specialType === 'account_adjustment' || finance.accounts.some(a => a.type === 'prepaid' && (a.id === tx.accountId || a.id === tx.toAccountId)))) {
      setProtectedTx(tx)
      return
    }
    if (tx.isShared) {
      setSelectedSharedTx(tx)
    } else {
      setSelectedTx(tx as any)
      setModalDefaultType(tx.type === 'adjustment' ? 'expense' : tx.type)
      setIsModalOpen(true)
    }
  }

  const handleCloseModal = () => {
    setIsModalOpen(false)
    setSelectedTx(null)
    setReimbursementShareId(undefined)
  }

  // Si aún no se ha verificado la sesión, mostramos shell sin parpadeo
  if (!authChecked) {
    return <div className="app-shell" />
  }

  // Si no hay sesión activa, mostramos la pantalla de login privado
  if (!user) {
    return <LoginPage onSuccess={() => setAuthChecked(false)} />
  }

  // Si hay sesión activa pero el almacenamiento del usuario aún se está hidratando, mostramos shell
  if (!finance.storageHydrated) {
    return <div className="app-shell" />
  }

  return (
    <div className="app-shell">
      {/* 1. Sidebar de navegación para Desktop (>= 1024px) */}
      <DesktopSidebar
        activeTab={tab}
        moreSubView={moreSubView}
        onTabChange={(newTab) => {
          setTab(newTab)
          scrollToTop()
        }}
        onSubViewChange={(newSubView) => {
          setMoreSubView(newSubView)
          scrollToTop()
        }}
        onOpenAdd={handleOpenAdd}
        syncStatus={syncStatus}
        pendingCount={pendingCount}
        userDisplayName={finance.profile?.displayName}
      />

      {/* Indicador discreto de sincronización móvil */}
      <div
        className={`sync-badge ${syncStatus}`}
        title={
          syncStatus === 'up_to_date' || syncStatus === 'synced'
            ? 'Al día con Supabase'
            : syncStatus === 'connected'
            ? 'Conectado a Supabase Realtime'
            : syncStatus === 'syncing'
            ? 'Sincronizando…'
            : syncStatus === 'connecting'
            ? 'Conectando con Supabase Realtime…'
            : syncStatus === 'offline'
            ? (pendingCount > 0 ? `${pendingCount} operaciones pendientes sin conexión` : 'Sin conexión')
            : 'Error de sincronización'
        }
      >
        <span className="sync-dot" />
        <span>
          {(syncStatus === 'up_to_date' || syncStatus === 'synced') && 'Al día'}
          {syncStatus === 'connected' && 'Conectado'}
          {syncStatus === 'syncing' && 'Sincronizando…'}
          {syncStatus === 'connecting' && 'Conectando…'}
          {syncStatus === 'offline' && (pendingCount > 0 ? `${pendingCount} offline` : 'Sin conexión')}
          {syncStatus === 'error' && 'Error de sincronización'}
        </span>
      </div>

      {/* 2. Contenedor principal de vistas */}
      <main className="main-content">
        {tab === 'home' && (
          <HomePage
            finance={finance}
            onAdd={handleOpenAdd}
            onSelectTransaction={handleSelectTransaction}
            onSelectSharedExpense={(tx) => setSelectedSharedTx(tx)}
            onNavigateToVariableEstimates={() => {
              setMoreSubView('variable_estimates')
              setTab('more')
              scrollToTop()
            }}
            onNavigateToReceivables={() => {
              setMoreSubView('receivables')
              setTab('more')
              scrollToTop()
            }}
            onNavigateToPlan={() => {
              setMoreSubView('plan')
              setTab('more')
              scrollToTop()
            }}
          />
        )}
        {tab === 'movements' && (
          <MovementsPage
            finance={finance}
            onAdd={handleOpenAdd}
            onSelectTransaction={handleSelectTransaction}
          />
        )}
        {tab === 'calendar' && (
          <CalendarPage
            finance={finance}
            onSelectTransaction={handleSelectTransaction}
          />
        )}
        {tab === 'savings' && <SavingsPage finance={finance} />}
        {tab === 'more' && (
          <MorePage
            finance={finance}
            payroll={payroll}
            user={user}
            subView={moreSubView}
            onSubViewChange={setMoreSubView}
            onNavigateToSavings={() => {
              setTab('savings')
              scrollToTop()
            }}
            onRecordReimbursement={(shareId) => {
              setReimbursementShareId(shareId)
              setModalDefaultType('income')
              setIsModalOpen(true)
            }}
            onRecordPayablePayment={(shareId) => {
              setPayDebtShareId(shareId)
              setIsPayDebtModalOpen(true)
            }}
            onSelectTransaction={handleSelectTransaction}
            onCheckForUpdate={checkForUpdate}
            onToast={showToast}
            onSignOut={() => {
              setUser(null)
              financeRef.current.resetSession()
            }}
          />
        )}
      </main>

      <nav className="bottom-nav">
        <button
          type="button"
          className={tab === 'home' ? 'active' : ''}
          onClick={() => {
            setTab('home')
            scrollToTop()
          }}
        >
          <span className="nav-icon"><AppIcon name="home" size={20} /></span>
          <span className="nav-label">Inicio</span>
        </button>
        <button
          type="button"
          className={tab === 'movements' ? 'active' : ''}
          onClick={() => {
            setTab('movements')
            scrollToTop()
          }}
        >
          <span className="nav-icon"><AppIcon name="receipt" size={20} /></span>
          <span className="nav-label">Movimientos</span>
        </button>
        <button
          type="button"
          className={tab === 'calendar' ? 'active' : ''}
          onClick={() => {
            setTab('calendar')
            scrollToTop()
          }}
        >
          <span className="nav-icon"><AppIcon name="calendar" size={20} /></span>
          <span className="nav-label">Calendario</span>
        </button>
        <button
          type="button"
          className={tab === 'savings' ? 'active' : ''}
          onClick={() => {
            setTab('savings')
            scrollToTop()
          }}
        >
          <span className="nav-icon"><AppIcon name="piggy-bank" size={20} /></span>
          <span className="nav-label">Ahorro</span>
        </button>
        <button
          type="button"
          className={tab === 'more' ? 'active' : ''}
          onClick={() => {
            if (tab === 'more') {
              if (moreSubView !== 'menu') {
                setMoreSubView('menu')
              }
            } else {
              setMoreSubView('menu')
              setTab('more')
            }
            scrollToTop()
          }}
        >
          <span className="nav-icon"><AppIcon name="more-horizontal" size={20} /></span>
          <span className="nav-label">Más</span>
        </button>
      </nav>

      <PwaUpdateBanner
        show={updateAvailable}
        isUpdating={isPwaUpdating}
        onUpdate={handlePwaUpdate}
      />

      {toast && (
        <div className={`toast-notification ${toast.type}`}>
          <AppIcon name={toast.type === 'success' ? 'check' : 'circle-alert'} size={16} />
          <span>{toast.message}</span>
        </div>
      )}

      <QuickActionSheet
        open={isActionSheetOpen}
        onClose={() => setIsActionSheetOpen(false)}
        onSelectExpense={() => {
          setSelectedTx(null)
          setModalDefaultType('expense')
          setIsModalOpen(true)
        }}
        onSelectIncome={() => {
          setSelectedTx(null)
          setModalDefaultType('income')
          setIsModalOpen(true)
        }}
        onSelectTransfer={() => {
          setSelectedTx(null)
          setModalDefaultType('transfer')
          setIsModalOpen(true)
        }}
        onSelectAdjust={() => {
          setIsAdjustBalanceModalOpen(true)
        }}
      />

      <PayDebtModal
        open={isPayDebtModalOpen}
        onClose={() => {
          setIsPayDebtModalOpen(false)
          setPayDebtShareId(undefined)
        }}
        accounts={ordinaryAccounts}
        transactions={finance.transactions}
        expenseShares={finance.expenseShares}
        cashTransactions={finance.cashTransactions}
        recurring={finance.recurring}
        initialShareId={payDebtShareId}
        onSubmit={(input) => {
          finance.recordPayablePayment(input)
          const targetStr = input.paymentMethod === 'cash' ? 'en Efectivo' : 'en Banco'
          showToast(`Pago registrado (-${input.amount.toFixed(2)} € ${targetStr})`, 'success')
        }}
        onAdjustDebt={finance.adjustDebt}
      />

      {selectedSharedTx && (
        <SharedExpenseDetailModal
          open={Boolean(selectedSharedTx)}
          onClose={() => setSelectedSharedTx(null)}
          expenseTransaction={selectedSharedTx}
          allTransactions={finance.transactions}
          expenseShares={finance.expenseShares}
          cashTransactions={finance.cashTransactions}
          onRecordReimbursement={(shareId) => {
            setSelectedSharedTx(null)
            setReimbursementShareId(shareId)
            setModalDefaultType('income')
            setIsModalOpen(true)
          }}
          onRecordPayablePayment={(shareId) => {
            setSelectedSharedTx(null)
            setPayDebtShareId(shareId)
            setIsPayDebtModalOpen(true)
          }}
          onEditExpense={(tx) => {
            setSelectedSharedTx(null)
            if ('accountId' in tx) {
              setSelectedTx(tx)
              setModalDefaultType('expense')
              setIsModalOpen(true)
            } else {
              setEditingCashTx(tx)
            }
          }}
        />
      )}

      <EditCashTransactionModal
        key={editingCashTx?.id || 'new-cash-modal'}
        open={Boolean(editingCashTx)}
        onClose={() => setEditingCashTx(null)}
        transaction={editingCashTx}
        categories={finance.categories}
        expenseShares={finance.expenseShares}
        sharedContacts={finance.sharedContacts}
        userId={finance.userId}
        onUpdate={(id, patch, shares) => finance.updateCashTransaction(id, patch, shares)}
        onDelete={(id) => finance.deleteCashTransaction(id)}
      />

      {protectedTx && <div className="modal-backdrop" onClick={() => setProtectedTx(null)}>
        <div className="modal gym-register-modal shortcuts-modal" role="dialog" aria-modal="true" aria-label="Detalle del movimiento" onClick={e => e.stopPropagation()}>
          <header className="modal-header shortcuts-modal-header"><div><h2>{protectedTx.description}</h2><p>{protectedTx.specialType === 'account_adjustment' ? 'Conciliación · no es consumo' : 'Movimiento del monedero'}</p></div><button className="close-button" type="button" aria-label="Cerrar" onClick={() => setProtectedTx(null)}>✕</button></header>
          <div className="gym-dialog-body">
            <div className="shortcuts-preview"><div><strong>{money(protectedTx.amount)}</strong><span>{new Date(protectedTx.date).toLocaleDateString('es-ES')}</span></div></div>
            {protectedTx.note && <p>{protectedTx.note}</p>}
            {protectedTx.specialType !== 'account_adjustment' && <button className="gym-cancel-button" type="button" onClick={() => { if (window.confirm('¿Eliminar este movimiento del monedero? El saldo se actualizará tras confirmarlo el servidor.')) { finance.deleteTransaction(protectedTx.id); setProtectedTx(null) } }}>Eliminar movimiento</button>}
            <button type="button" className="primary-button" onClick={() => setProtectedTx(null)}>Cerrar</button>
          </div>
        </div>
      </div>}

      <AddTransactionModal
        key={selectedTx?.id || (isModalOpen ? 'open-new-modal' : 'closed-new-modal')}
        open={isModalOpen}
        onClose={handleCloseModal}
        accounts={ordinaryAccounts}
        categories={finance.categories}
        transactions={finance.transactions}
        expenseShares={finance.expenseShares}
        sharedContacts={finance.sharedContacts}
        cashTransactions={finance.cashTransactions}
        defaultType={modalDefaultType}
        initialTransaction={selectedTx}
        initialReimbursementShareId={reimbursementShareId}
        userId={finance.userId}
        onAdd={finance.addTransaction}
        onAddShared={finance.addSharedExpense}
        onUpdate={finance.updateTransaction}
        onDelete={finance.deleteTransaction}
        onAddCashTransaction={finance.addCashTransaction}
        onUpdateCashTransaction={finance.updateCashTransaction}
        onDeleteCashTransaction={finance.deleteCashTransaction}
        onRecordTransfer={finance.recordTransfer}
        onSwitchMedium={finance.switchMovementMedium}
        onConvertMovementType={finance.convertMovementType}
        onRecordReimbursement={(input) => {
          finance.recordReimbursement(input)
          const targetStr = input.paymentMethod === 'cash' ? 'en Efectivo' : 'en Banco'
          showToast(`Reembolso registrado (+${input.amount.toFixed(2)} € ${targetStr})`, 'success')
        }}
      />

      <AdjustBalanceModal
        open={isAdjustBalanceModalOpen}
        onClose={() => setIsAdjustBalanceModalOpen(false)}
        accounts={ordinaryAccounts}
        cashBalance={selectCashBalance(finance.cashTransactions)}
        onAdjustCash={(realAmt, date, note) => {
          finance.adjustCashToAmount(realAmt, date, note)
          showToast('Saldo de efectivo ajustado', 'success')
        }}
        onAdjustAccount={(accId, realAmt, date, note) => {
          finance.adjustAccountToAmount(accId, realAmt, date, note)
          showToast('Saldo de cuenta bancaria ajustado', 'success')
        }}
      />

      <CashWithdrawalLinkModal
        open={Boolean(pendingWithdrawalToLink)}
        transaction={pendingWithdrawalToLink}
        onClose={() => setPendingWithdrawalToLink(null)}
        onConfirm={(tx) => {
          const alreadyLinked = (finance.cashTransactions ?? []).some(
            (c) => c.bankTransactionId === tx.id
          )
          if (!alreadyLinked) {
            finance.addCashTransaction({
              type: 'income',
              amount: tx.amount,
              date: tx.date,
              description: 'Retirada de cajero',
              bankTransactionId: tx.id,
              note: 'Transferido desde Banco',
            })
            showToast(`${money(tx.amount)} añadidos a Efectivo`, 'success')
          }
          setPendingWithdrawalToLink(null)
        }}
      />
    </div>
  )
}
