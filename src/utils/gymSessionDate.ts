// Use the user's calendar day, never UTC's date at local midnight.
export function gymCalendarDay(now = new Date(), offset = 0): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

// A midday UTC timestamp preserves the chosen economic date in the ledger.
export function gymSessionTimestamp(day: string, now = new Date()): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > gymCalendarDay(now)) throw new Error('Elige una fecha válida, no posterior a hoy.')
  const stamp = new Date(day + 'T12:00:00.000Z')
  if (!Number.isFinite(stamp.getTime()) || stamp.toISOString().slice(0, 10) !== day) throw new Error('Elige una fecha válida.')
  return stamp.toISOString()
}
