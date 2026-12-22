export type AccountType = 'spending' | 'savings' | 'prepaid'
export type TransactionType = 'expense' | 'income' | 'transfer'
export type RecurringFrequency = 'weekly' | 'monthly' | 'yearly'

export interface Account {
  id: string
  name: string
  type: AccountType
  initialBalance: number
  balance?: number
}

export interface Category {
  id: string
  name: string
  color: string
  icon: string // legacy o iconKey
  iconKey?: string
  isHistorical?: boolean
}

export type IncomeKind = 'income' | 'reimbursement'
export type SpecialMovementType = 'normal' | 'cash_withdrawal' | 'reimbursement' | 'transfer' | 'account_adjustment'
export type ExpenseNature = 'fixed' | 'variable' | 'extraordinary'

export type PaymentMethod = 'bank' | 'bizum' | 'cash'

export interface AttachmentMetadata {
  id: string
  fileName: string
  mimeType: string
  fileSize: number
  storagePath: string
  createdAt: string
}

export interface Transaction {
  id: string
  type: TransactionType
  amount: number
  accountId: string
  toAccountId?: string
  categoryId?: string
  description: string
  date: string
  note?: string
  recurringPaymentId?: string
  incomeKind?: IncomeKind
  budgetMonth?: string // YYYY-MM: mes cuyo presupuesto financia este ingreso
  parentExpenseId?: string
  expenseShareId?: string
  isShared?: boolean
  specialType?: SpecialMovementType
  expenseNature?: ExpenseNature
  giftRecipient?: string
  paidBy?: 'user' | 'contact'
  payerContactId?: string
  payerName?: string
  paymentMethod?: PaymentMethod
  attachments?: AttachmentMetadata[]
}

export type CreateTransactionInput = Omit<Transaction, 'id'>
export type UpdateTransactionInput = Partial<CreateTransactionInput>

export interface SharedContact {
  id: string
  displayName: string
  createdAt?: string
  updatedAt?: string
}

export type CreateSharedContactInput = Omit<SharedContact, 'id' | 'createdAt' | 'updatedAt'>
export type UpdateSharedContactInput = Partial<CreateSharedContactInput>

export interface ExpenseShare {
  id: string
  expenseTransactionId: string
  contactId?: string
  participantName: string
  isPayerShare: boolean
  isUserShare?: boolean
  expectedAmount: number
  forgivenAmount?: number
  createdAt?: string
  updatedAt?: string
}

export type CreateExpenseShareInput = Omit<ExpenseShare, 'id' | 'createdAt' | 'updatedAt'>
export type UpdateExpenseShareInput = Partial<CreateExpenseShareInput>

export type ExpenseShareStatus = 'pending' | 'partial' | 'received'

export interface RecurringSharingParticipant {
  contactId?: string
  name: string
  amount: number
  isUserShare?: boolean
}

export interface RecurringSharingTemplate {
  includePayer: boolean
  splitType: 'equal' | 'custom'
  participants: RecurringSharingParticipant[]
  payer?: 'user' | 'contact'
  payerName?: string
  payerContactId?: string
  settlementPaymentMethod?: PaymentMethod
  settlementAccountId?: string
}

export interface SavingsGoal {
  id: string
  name: string
  target: number
  current: number // cantidad asignada actual del ahorro libre
  targetDate?: string
  icon?: string // legacy
  iconKey?: string
  completed?: boolean
}

export type CreateSavingsGoalInput = Omit<SavingsGoal, 'id' | 'current'> & {
  current?: number
}
export type UpdateSavingsGoalInput = Partial<Omit<SavingsGoal, 'id'>>

export type RecurringIncomeSourceType = 'salary' | 'pension' | 'rental' | 'benefit' | 'other'

export const RECURRING_INCOME_SOURCE_LABELS: Record<RecurringIncomeSourceType, string> = {
  salary: 'Nómina',
  pension: 'Pensión',
  rental: 'Alquiler',
  benefit: 'Prestación / ayuda',
  other: 'Otros ingresos',
}

export interface RecurringPayment {
  id: string
  name: string
  amount: number
  categoryId: string
  accountId: string
  frequency: RecurringFrequency
  nextDate: string
  active: boolean
  isShared?: boolean
  sharingTemplate?: RecurringSharingTemplate
  type?: 'expense' | 'income'
  incomeSourceType?: RecurringIncomeSourceType | string
  installmentsCount?: number
  paymentMethod?: PaymentMethod
  paidBy?: 'user' | 'contact'
  payerName?: string
  payerContactId?: string
  expensePaymentMethod?: PaymentMethod
  settlementPaymentMethod?: PaymentMethod
  settlementAccountId?: string
}

export type CreateRecurringPaymentInput = Omit<RecurringPayment, 'id'>
export type UpdateRecurringPaymentInput = Partial<CreateRecurringPaymentInput>

export type BudgetPeriod = 'monthly'

export interface Budget {
  id: string
  categoryId: string
  amountLimit: number
  period: BudgetPeriod
  monthlyLimit?: number
}

export type CreateBudgetInput = {
  categoryId: string
  amountLimit: number
  period?: BudgetPeriod
}

export type UpdateBudgetInput = Partial<CreateBudgetInput>

/* ==========================================================================
   Planificación Financiera de Medio Plazo (Reservas, Estacionalidad, Plan)
   ========================================================================== */

/**
 * Reserva: Dinero del ahorro existente reservado para gastos previsibles futuros
 * (Navidad, vacaciones de verano, seguros, matrículas, etc.).
 * No altera totalMoney, no es gasto ni transferencia.
 */
export interface Reserve {
  id: string
  name: string
  targetAmount: number
  currentAllocated: number
  targetDate: string // YYYY-MM-DD
  iconKey: string
  active: boolean
  note?: string
  specialPeriodId?: string | null
}

export type CreateReserveInput = Omit<Reserve, 'id' | 'currentAllocated'> & {
  currentAllocated?: number
}
export type UpdateReserveInput = Partial<Omit<Reserve, 'id'>>

export type SpecialPeriodType = 'normal' | 'expected_high_spend' | 'expected_low_spend'

/**
 * Periodo Especial / Estacionalidad: Meses o intervalos temporales con gastos extraordinarios previstos
 * (Navidad, vacaciones, etc.), para evitar falsos positivos de gasto excesivo.
 */
export interface SpecialPeriod {
  id: string
  name: string
  startDate: string // YYYY-MM-DD
  endDate: string // YYYY-MM-DD
  expectedExtraBudget?: number | null
  type: SpecialPeriodType
  futureStatus?: 'confirmed' | 'possible' | 'paid'
  paidTransactionId?: string
  futureCategoryId?: string
  futurePaymentMethod?: 'bank' | 'bizum' | 'cash'
  note?: string
}

export type CreateSpecialPeriodInput = Omit<SpecialPeriod, 'id'>
export type UpdateSpecialPeriodInput = Partial<CreateSpecialPeriodInput>

export type SavingsTargetType = 'percentage' | 'fixed'
export type EmergencyFundTargetType = 'months' | 'fixed'

export interface FinancialPlanSettings {
  monthlyIncome: number
  targetSavingsType: SavingsTargetType
  targetSavingsValue: number // porcentaje (ej. 15) o importe en € (ej. 250)
  emergencyFundTargetType: EmergencyFundTargetType
  emergencyFundTargetValue: number // número de meses (ej. 3 o 6) o importe en € (ej. 3000)
  emergencyFundCurrent: number // cantidad asignada del ahorro existente al fondo de emergencia
  essentialCategoryIds: string[]
}

export type UpdatePlanSettingsInput = Partial<FinancialPlanSettings>
 
export type UserRole = 'user' | 'admin'

/**
 * Perfil privado del usuario para personalización y saludo.
 */
export interface UserProfile {
  displayName: string
  role?: UserRole
}

export type UpdateProfileInput = Partial<UserProfile>

/* ==========================================================================
   Gastos Variables Previstos (estimación por uso periódico)
   ========================================================================== */

export type FrequencyType = 'per_week' | 'per_month'

export interface VariableExpenseEstimate {
  id: string
  name: string
  categoryId: string
  unitCost: number
  frequencyType: FrequencyType
  frequencyValue: number
  active: boolean
  createdAt?: string
  updatedAt?: string
}

export type CreateVariableExpenseEstimateInput = Omit<VariableExpenseEstimate, 'id' | 'createdAt' | 'updatedAt'>
export type UpdateVariableExpenseEstimateInput = Partial<CreateVariableExpenseEstimateInput>

/* ==========================================================================
   Módulo de Efectivo (Dinero físico independiente)
   ========================================================================== */

export type CashMovementType = 'income' | 'expense' | 'adjustment'

export interface CashTransaction {
  id: string
  type: CashMovementType
  amount: number // Positivo para income y expense; positivo o negativo para adjustment
  description: string
  date: string // ISO string o YYYY-MM-DD
  categoryId?: string
  note?: string
  expenseNature?: ExpenseNature
  bankTransactionId?: string // Enlace opcional a la retirada bancaria de cajero
  isShared?: boolean
  paidBy?: 'user' | 'contact'
  payerContactId?: string
  payerName?: string
  paymentMethod?: PaymentMethod
  attachments?: AttachmentMetadata[]
  createdAt?: string
  updatedAt?: string
}

export type CreateCashTransactionInput = Omit<CashTransaction, 'id' | 'createdAt' | 'updatedAt'>
export type UpdateCashTransactionInput = Partial<CreateCashTransactionInput>


