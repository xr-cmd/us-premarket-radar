/**
 * US NYSE/NASDAQ Trading Calendar & Pre-Market Window Guard
 * Handles America/New_York timezone conversion and EDT/EST dual-cron deduplication.
 */

const NYSE_HOLIDAYS = new Set([
  // 2025
  '2025-01-01', // New Year's Day
  '2025-01-09', // National Day of Mourning (President Jimmy Carter)
  '2025-01-20', // Martin Luther King Jr. Day
  '2025-02-17', // Presidents' Day
  '2025-04-18', // Good Friday
  '2025-05-26', // Memorial Day
  '2025-06-19', // Juneteenth
  '2025-07-04', // Independence Day
  '2025-09-01', // Labor Day
  '2025-11-27', // Thanksgiving
  '2025-12-25', // Christmas Day
  // 2026
  '2026-01-01', // New Year's Day
  '2026-01-19', // Martin Luther King Jr. Day
  '2026-02-16', // Presidents' Day
  '2026-04-03', // Good Friday
  '2026-05-25', // Memorial Day
  '2026-06-19', // Juneteenth
  '2026-07-03', // Independence Day (observed)
  '2026-09-07', // Labor Day
  '2026-11-26', // Thanksgiving
  '2026-12-25', // Christmas Day
  // 2027
  '2027-01-01', // New Year's Day
  '2027-01-18', // Martin Luther King Jr. Day
  '2027-02-15', // Presidents' Day
  '2027-03-26', // Good Friday
  '2027-05-31', // Memorial Day
  '2027-06-18', // Juneteenth (observed)
  '2027-07-05', // Independence Day (observed)
  '2027-09-06', // Labor Day
  '2027-11-25', // Thanksgiving
  '2027-12-24'  // Christmas Day (observed)
]);

/**
 * Extract NY local date/time parts using Intl.DateTimeFormat.
 * @param {Date} [date=new Date()]
 */
export function getNYTimeParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  const parts = Object.fromEntries(
    formatter.formatToParts(date).map((p) => [p.type, p.value])
  );

  const hour = parts.hour === '24' ? 0 : Number(parts.hour);
  const minute = Number(parts.minute);
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;

  return {
    dateStr,
    weekday: parts.weekday,
    hour,
    minute,
    totalMinutes: hour * 60 + minute,
    formatted: `${dateStr} ${String(hour).padStart(2, '0')}:${parts.minute} ET`
  };
}

/**
 * Format Beijing Time (Asia/Shanghai) string for display.
 * @param {Date} [date=new Date()]
 */
export function getBeijingTimeString(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  return `${formatter.format(date)} 北京时间`;
}

/**
 * Check if a YYYY-MM-DD date string is a regular NYSE/NASDAQ trading day.
 * @param {string} dateStr
 */
export function isNYSETradingDay(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (utcDay === 0 || utcDay === 6) return false;
  if (NYSE_HOLIDAYS.has(dateStr)) return false;
  return true;
}

/**
 * Returns true if NY local time is within the pre-market target window (08:05 - 08:55 ET).
 * Used by dual-cron GitHub Actions schedules to handle EDT/EST automatically.
 * @param {Date} [date=new Date()]
 */
export function isInPreMarketWindow(date = new Date()) {
  const { totalMinutes } = getNYTimeParts(date);
  // 08:05 = 485, 08:55 = 535
  return totalMinutes >= 485 && totalMinutes <= 535;
}

/**
 * Returns true if NY local time is within regular US trading hours + close settle (09:30 - 16:15 ET).
 * @param {Date} [date=new Date()]
 */
export function isInIntradayWindow(date = new Date()) {
  const { totalMinutes } = getNYTimeParts(date);
  // 09:30 = 570, 16:15 = 975
  return totalMinutes >= 570 && totalMinutes <= 975;
}
