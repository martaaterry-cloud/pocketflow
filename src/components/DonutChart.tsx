import { useState, useMemo } from 'react'
import type { CashTransaction, Category, ExpenseShare, SpecialPeriod, Transaction } from '../models/finance'
import { selectTravelGroupedCategoryExpenses } from '../utils/travelChartSelectors'
import { money } from '../utils/money'
import {
  selectEconomicCategoryExpenses,
  type NetCategoryExpense,
} from '../utils/sharedExpenseSelectors'
import type { EconomicSource } from '../utils/economicClassification'
import { AppIcon } from '../ui/icons'

export interface DonutCategoryItem {
  id: string
  name: string
  amount: number
  percentage: number
  color: string
  iconKey?: string
}

interface DonutChartProps {
  transactions?: Transaction[]
  cashTransactions?: CashTransaction[]
  expenseShares?: ExpenseShare[]
  source?: EconomicSource
  dateRange?: { start: Date; end: Date }
  categories?: Category[]
  netCategoryItems?: NetCategoryExpense[]
  grossCategoryItems?: Array<{
    id: string
    name: string
    amount: number
    percentage: number
    color: string
    iconKey?: string
  }>
  referenceDate?: Date
  travelGroups?: SpecialPeriod[]
  initialMode?: 'net' | 'gross'
  onSelectCategoryFilter?: (categoryId: string) => void
}

export function DonutChart({
  transactions = [],
  categories = [],
  cashTransactions = [],
  expenseShares = [],
  source = 'total',
  dateRange,
  netCategoryItems,
  grossCategoryItems,
  referenceDate = new Date(),
  travelGroups = [],
  initialMode = 'net',
  onSelectCategoryFilter,
}: DonutChartProps) {
  const [mode, setMode] = useState<'net' | 'gross'>(initialMode)
  const [groupTrips, setGroupTrips] = useState(false)
  const [openTravelId, setOpenTravelId] = useState<string | null>(null)
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null)
  const [showAllCategories, setShowAllCategories] = useState(false)

  // 1. Calcular categorías netas o brutas según el modo seleccionado
  const rawItems = useMemo<DonutCategoryItem[]>(() => {
    if (mode === 'net') {
      const items =
        netCategoryItems ??
        selectEconomicCategoryExpenses(transactions, cashTransactions, categories, referenceDate, 'month', expenseShares, source, 'net', dateRange)
      return items.map((i) => ({
        id: i.id,
        name: i.name,
        amount: i.amount,
        percentage: i.percentage,
        color: i.color,
        iconKey: (i as any).iconKey || (i as any).icon,
      }))
    } else {
      const items =
        grossCategoryItems ??
        selectEconomicCategoryExpenses(transactions, cashTransactions, categories, referenceDate, 'month', expenseShares, source, 'gross', dateRange)
      return items.map((i) => ({
        id: i.id,
        name: i.name,
        amount: i.amount,
        percentage: i.percentage,
        color: i.color,
        iconKey: (i as any).iconKey || (i as any).icon,
      }))
    }
  }, [mode, netCategoryItems, grossCategoryItems, transactions, cashTransactions, expenseShares, source, dateRange, categories, referenceDate])

  const grouped = useMemo(() =>
    selectTravelGroupedCategoryExpenses(transactions,cashTransactions,expenseShares,categories,
      travelGroups,referenceDate,source,mode,dateRange),
    [transactions,cashTransactions,expenseShares,categories,travelGroups,referenceDate,source,mode,dateRange])
  const openTrip = grouped.trips.find(t => t.id === openTravelId)
  const chartItems = groupTrips
    ? openTrip ? openTrip.categories : grouped.items
    : rawItems

  // Filtrar solo categorías con gasto > 0 y ordenar de mayor a menor
  const activeItems = useMemo(() => {
    return chartItems
      .filter((item) => item.amount > 0)
      .sort((a, b) => b.amount - a.amount)
  }, [chartItems])

  const total = useMemo(() => {
    return Math.round(activeItems.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
  }, [activeItems])

  // Calcular porcentajes exactos sobre el total activo
  const itemsWithExactPercentage = useMemo(() => {
    if (total <= 0) return []
    return activeItems.map((item) => {
      const pct = Math.round((item.amount / total) * 100)
      return {
        ...item,
        percentage: pct,
      }
    })
  }, [activeItems, total])

  // Construcción del gradiente cónico para la rosquilla
  const gradient = useMemo(() => {
    if (total <= 0 || itemsWithExactPercentage.length === 0) {
      return '#e2e8f0 0% 100%'
    }

    let cursor = 0
    return itemsWithExactPercentage
      .map((item) => {
        const start = cursor
        const share = (item.amount / total) * 100
        cursor += share
        return `${item.color} ${start}% ${cursor}%`
      })
      .join(', ')
  }, [itemsWithExactPercentage, total])

  const selectedItem = useMemo(() => {
    if (!selectedCategoryId) return null
    return itemsWithExactPercentage.find((i) => i.id === selectedCategoryId) ?? null
  }, [selectedCategoryId, itemsWithExactPercentage])

  const handleToggleCategory = (id: string) => {
    setSelectedCategoryId((prev) => (prev === id ? null : id))
  }

  const displayedLegendItems = showAllCategories
    ? itemsWithExactPercentage
    : itemsWithExactPercentage.slice(0, 5)

  return (
    <div className="donut-container-card">
      {/* Selector compacto Neto / Bruto */}
      <div className="donut-mode-header">
        <span className="donut-mode-label">
          {mode === 'net' ? 'Gasto neto personal' : 'Gasto bruto total'}
        </span>
        <div className="donut-segmented-toggle" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'net'}
            className={`donut-toggle-btn ${mode === 'net' ? 'active' : ''}`}
            onClick={() => {
              setMode('net')
              setSelectedCategoryId(null)
            }}
          >
            Neto
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'gross'}
            className={`donut-toggle-btn ${mode === 'gross' ? 'active' : ''}`}
            onClick={() => {
              setMode('gross')
              setSelectedCategoryId(null)
            }}
          >
            Bruto
          </button>
        </div>
      </div>

      {grouped.trips.length > 0 && (
        <div style={{display:'flex', gap:8, padding:'4px 12px 12px', alignItems:'center', flexWrap:'wrap'}}>
          <button type="button" className={groupTrips ? 'donut-toggle-btn' : 'donut-toggle-btn active'}
            aria-pressed={!groupTrips} onClick={()=>{setGroupTrips(false);setOpenTravelId(null);setSelectedCategoryId(null)}}>
            Categorías
          </button>
          <button type="button" className={groupTrips ? 'donut-toggle-btn active' : 'donut-toggle-btn'}
            aria-pressed={groupTrips} onClick={()=>{setGroupTrips(true);setOpenTravelId(null);setSelectedCategoryId(null)}}>
            Agrupar viajes
          </button>
        </div>
      )}
      {groupTrips && openTrip && (
        <div style={{padding:'0 12px 12px',display:'flex',alignItems:'center',gap:8}}>
          <button type="button" className="text-button" onClick={()=>{setOpenTravelId(null);setSelectedCategoryId(null)}}>← Volver a todos los gastos</button>
          <strong>{openTrip.name}</strong>
        </div>
      )}

      {/* Gráfico circular con centro interactivo */}
      <div className="donut-visual-wrap">
        <div
          className="donut-ring"
          style={{ background: `conic-gradient(${gradient})` }}
          onClick={() => setSelectedCategoryId(null)}
          title="Toca para deseleccionar"
        >
          <div
            className={`donut-center-interactive ${selectedItem ? 'highlighted clickable' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              if (selectedItem && groupTrips && selectedItem.id.startsWith('travel:')) {
                setOpenTravelId(selectedItem.id)
                setSelectedCategoryId(null)
              } else if (selectedItem && onSelectCategoryFilter && !openTrip) {
                onSelectCategoryFilter(selectedItem.id)
              } else {
                setSelectedCategoryId(null)
              }
            }}
            role={selectedItem && onSelectCategoryFilter ? 'button' : undefined}
            tabIndex={selectedItem && onSelectCategoryFilter ? 0 : undefined}
            title={selectedItem && onSelectCategoryFilter ? `Ver movimientos de ${selectedItem.name}` : undefined}
          >
            {selectedItem ? (
              <>
                <span className="donut-center-name" title={selectedItem.name}>
                  {selectedItem.name}
                </span>
                <strong className="donut-center-amount">{money(selectedItem.amount)}</strong>
                <span className="donut-center-sub">
                  {selectedItem.percentage} % · {onSelectCategoryFilter ? 'Toca para ver detalle' : 'del gasto'}
                </span>
              </>
            ) : (
              <>
                <span className="donut-center-label">Gastado</span>
                <strong className="donut-center-amount">{money(total)}</strong>
                <span className="donut-center-sub">este mes</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Leyenda interactiva de categorías */}
      {itemsWithExactPercentage.length > 0 ? (
        <div className="donut-legend-section">
          <div className="donut-legend-list">
            {displayedLegendItems.map((item) => {
              const isSelected = selectedCategoryId === item.id
              return (
                <div
                  key={item.id}
                  className={`donut-legend-row ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    if (groupTrips && item.id.startsWith('travel:')) {
                      setOpenTravelId(item.id)
                      setSelectedCategoryId(null)
                    } else {
                      handleToggleCategory(item.id)
                      if (onSelectCategoryFilter && !openTrip) onSelectCategoryFilter(item.id)
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`${item.name}: ${money(item.amount)}, ${item.percentage}% del gasto. Toca para ver detalle.`}
                >
                  <div className="donut-legend-left">
                    <span className="donut-legend-dot" style={{ background: item.color }} />
                    <span className="donut-legend-name">{item.name}</span>
                  </div>
                  <div className="donut-legend-right">
                    <strong className="donut-legend-amount">{money(item.amount)}</strong>
                    <span className="donut-legend-percentage">{item.percentage} %</span>
                    {(onSelectCategoryFilter || (groupTrips && item.id.startsWith('travel:'))) && (
                      <button
                        type="button"
                        className="btn-icon-subtle"
                        onClick={(e) => {
                          e.stopPropagation()
                          if (groupTrips && item.id.startsWith('travel:')) {setOpenTravelId(item.id);setSelectedCategoryId(null)}
                          else if (onSelectCategoryFilter && !openTrip) onSelectCategoryFilter(item.id)
                        }}
                        title={groupTrips && item.id.startsWith('travel:') ? `Ver categorías de ${item.name}` : `Ver movimientos de ${item.name}`}
                        aria-label={`Ver movimientos de ${item.name}`}
                      >
                        <AppIcon name="chevron-right" size={14} />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {itemsWithExactPercentage.length > 5 && (
            <button
              type="button"
              className="donut-expand-btn"
              onClick={() => setShowAllCategories((prev) => !prev)}
            >
              {showAllCategories
                ? 'Mostrar menos'
                : `Ver todas (${itemsWithExactPercentage.length})`}
            </button>
          )}
        </div>
      ) : (
        <p className="donut-empty-notice">No hay gastos registrados en este mes.</p>
      )}
    </div>
  )
}
