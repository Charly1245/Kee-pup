const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const FULL_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function isValidMonthDay(monthDay: string): boolean {
  return /^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(monthDay);
}

export function formatMonthDay(monthDay: string): string {
  if (!isValidMonthDay(monthDay)) return monthDay || 'Unset';
  const [mStr, dStr] = monthDay.split('-');
  const monthIdx = Number(mStr) - 1;
  const dayNum = Number(dStr);
  return `${MONTH_NAMES[monthIdx]} ${dayNum}`;
}

export function formatMonthDayFull(monthDay: string): string {
  if (!isValidMonthDay(monthDay)) return monthDay || 'Unset';
  const [mStr, dStr] = monthDay.split('-');
  const monthIdx = Number(mStr) - 1;
  const dayNum = Number(dStr);
  return `${FULL_MONTH_NAMES[monthIdx]} ${dayNum}`;
}

export function getNextOccurrenceDate(monthDay: string, now = new Date()): Date {
  const [mStr, dStr] = isValidMonthDay(monthDay) ? monthDay.split('-') : ['01', '01'];
  const month = Number(mStr) - 1;
  const day = Number(dStr);

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let target = new Date(now.getFullYear(), month, day);
  if (target < today) {
    target = new Date(now.getFullYear() + 1, month, day);
  }
  return target;
}

export function getDaysUntil(monthDay: string, now = new Date()): number {
  if (!isValidMonthDay(monthDay)) return 999;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const next = getNextOccurrenceDate(monthDay, now);
  const diffMs = next.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function getNextOccurrenceIso(monthDay: string, now = new Date()): string {
  const target = getNextOccurrenceDate(monthDay, now);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatCountdownLabel(daysUntil: number): string {
  if (daysUntil === 0) return 'Today';
  if (daysUntil === 1) return 'Tomorrow';
  if (daysUntil === 2) return 'In 2 days';
  return `In ${daysUntil} days`;
}

export function getPartOfDay(now = new Date()): 'morning' | 'afternoon' | 'evening' {
  const hour = now.getHours();
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

export function getMonthDaysGrid(year: number, monthIndex: number): (number | null)[] {
  const firstDay = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDay; i += 1) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push(d);
  }
  return cells;
}

export function getFullMonthName(monthIndex: number): string {
  return FULL_MONTH_NAMES[monthIndex] || 'January';
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    const d = (ts as { toDate: () => Date }).toDate();
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return 'Recent';
}
