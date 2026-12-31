/**
 * Packing timing, and how long there is until departure.
 *
 * `daysUntil` lives on the frontend because the viewer's calendar day is the
 * one that matters and the server's is not necessarily the same one. That
 * makes it a date boundary — the piece of logic most likely to be wrong and
 * least likely to be noticed, since it is only wrong on the day it counts.
 *
 * `today` is a parameter rather than a call to `new Date()` inside, so the
 * tests can stand on a boundary instead of waiting for one.
 */

/** The four timings, in escalating order — how the 打包時機 column sorts. */
export const TIMINGS = ['whenever', 'night_before', 'day_of', 'just_before']

/**
 * Parse a YYYY-MM-DD date into a UTC midnight timestamp.
 *
 * Deliberately not `new Date(string)` on a full ISO timestamp: a bare
 * YYYY-MM-DD is parsed as UTC while YYYY-MM-DDTHH:mm is parsed as local, so
 * mixing the two shifts dates by a day for anyone east or west of Greenwich.
 * Splitting the parts sidesteps the question entirely.
 */
function toUtcDay(value) {
  if (!value) return null
  if (value instanceof Date) {
    return Date.UTC(value.getFullYear(), value.getMonth(), value.getDate())
  }
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number)
  if (!year || !month || !day) return null
  return Date.UTC(year, month - 1, day)
}

const DAY = 24 * 60 * 60 * 1000

/**
 * Whole days from `today` until `departureAt`. Negative once it has passed.
 * Returns null when either date is missing.
 */
export function daysUntil(departureAt, today) {
  const from = toUtcDay(today)
  const to = toUtcDay(departureAt)
  if (from === null || to === null) return null
  return Math.round((to - from) / DAY)
}

/** A list's 出發 column: 今天, 明天, `{n} 天後`, `{n} 天前` once past, — with none. */
export function departureLabel(departureAt, today) {
  if (!departureAt) return '—'
  const days = daysUntil(departureAt, today)
  if (days === 0) return '今天'
  if (days === 1) return '明天'
  if (days < 0) return `${-days} 天前`
  return `${days} 天後`
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** A list's 日期 column: "12/31 Thu", with the year when it is not `today`'s, — with none. */
export function dateLabel(date, today) {
  if (!date) return '—'
  const short = date.slice(5).replace('-', '/')
  const year = date.slice(0, 4) === String(today).slice(0, 4) ? '' : `${date.slice(0, 4)}/`
  return `${year}${short} ${WEEKDAYS[new Date(toUtcDay(date)).getUTCDay()]}`
}
