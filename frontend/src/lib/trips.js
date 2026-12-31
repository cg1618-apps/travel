/**
 * Leg times. Stored as instants; shown and entered in the UTC offset each is
 * written in, Taiwan's unless another was chosen, whatever timezone the viewing
 * device is in.
 */

import { entryName } from './entryTypes'
import { DONE_LABEL, FLEXIBLE_LABEL, NOT_DONE_LABEL, TICKET_STATUS_LABELS } from './labels'
import { untickedLabels } from './legTypes'
import { WEEKDAYS, daysUntil, departureLabel } from './timing'

export const TAIPEI = 'Asia/Taipei'

/** "2h53m"; null when either end is unset, since a half-known leg has no length. */
export function formatDuration(departsAt, arrivesAt) {
  if (!departsAt || !arrivesAt) return null
  const total = Math.round((new Date(arrivesAt) - new Date(departsAt)) / 60000)
  const h = Math.floor(total / 60)
  const m = total % 60
  return h ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`
}

function parts(iso) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: TAIPEI, weekday: 'short', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  return Object.fromEntries(fmt.formatToParts(new Date(iso)).map((p) => [p.type, p.value]))
}

export function formatTaipei(iso) {
  const p = parts(iso)
  return `${p.weekday} ${p.month}/${p.day} ${p.hour}:${p.minute}`
}

export function taipeiInputValue(iso) {
  const p = parts(iso)
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

/** A UTC offset is minutes; null is Taiwan's, which keeps no daylight saving. */
export const TAIPEI_OFFSET = 480
const pad = (number) => String(number).padStart(2, '0')
const offsetParts = (offset) => {
  const minutes = Math.abs(offset ?? TAIPEI_OFFSET)
  return { sign: (offset ?? TAIPEI_OFFSET) < 0 ? '-' : '+', h: Math.floor(minutes / 60), m: minutes % 60 }
}

/** "UTC+8", "UTC-3:30". */
export function offsetLabel(offset) {
  const { sign, h, m } = offsetParts(offset)
  return `UTC${sign}${h}${m ? `:${pad(m)}` : ''}`
}

/** " (UTC+9)" after a time that is not on Taiwan's clock, else nothing. */
export const offsetNote = (offset) =>
  (offset ?? TAIPEI_OFFSET) === TAIPEI_OFFSET ? '' : ` (${offsetLabel(offset)})`

/** An instant as a clock at that offset shows it, `YYYY-MM-DDTHH:MM`, and back. */
export const localValue = (iso, offset = null) =>
  new Date(new Date(iso).getTime() + (offset ?? TAIPEI_OFFSET) * 60_000).toISOString().slice(0, 16)
export function fromLocalValue(value, offset = null) {
  const { sign, h, m } = offsetParts(offset)
  return `${value}:00${sign}${pad(h)}:${pad(m)}`
}

const localDay = (iso, offset) => localValue(iso, offset).slice(0, 10)
const weekdayOf = (day) => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]

/** "Thu 09/24 18:06" at the offset, with `note` naming it when it is not Taiwan's. */
export function formatLocal(iso, offset = null, note = offsetNote(offset)) {
  const [day, clock] = localValue(iso, offset).split('T')
  return `${weekdayOf(day)} ${day.slice(5).replace('-', '/')} ${clock}${note}`
}

/** The arrival under a leg's departure: the clock alone when it is the same local day. */
export function formatArrival(departsAt, arrivesAt, departsOffset = null, arrivesOffset = null) {
  if (!departsAt || localDay(departsAt, departsOffset) !== localDay(arrivesAt, arrivesOffset)) {
    return formatLocal(arrivesAt, arrivesOffset)
  }
  return `${localValue(arrivesAt, arrivesOffset).slice(11)}${offsetNote(arrivesOffset)}`
}

/**
 * A leg's times on one line, coping with either being unset:
 * "Thu 09/24 18:06 – 20:59 · 2h53m", "Thu 09/24 18:06" when only the departure
 * is known or the two are the same instant, "– Thu 09/24 20:59" when only the
 * arrival is. Null when neither is set.
 */
export function formatLegTimes({
  departs_at: departs,
  arrives_at: arrives,
  departs_utc_offset: from = null,
  arrives_utc_offset: to = null,
}) {
  if (!departs && !arrives) return null
  if (!departs) return `– ${formatLocal(arrives, to)}`
  if (!arrives || new Date(arrives).getTime() === new Date(departs).getTime()) {
    return formatLocal(departs, from)
  }
  // Both ends on one clock: its offset is named once, at the end.
  const note = offsetNote(from) === offsetNote(to) ? '' : offsetNote(from)
  return `${formatLocal(departs, from, note)} – ${formatArrival(departs, arrives, from, to)} · ${formatDuration(departs, arrives)}`
}

const ms = (iso) => new Date(iso).getTime()
const legEnd = (leg) => leg.arrives_at ?? leg.departs_at ?? null

/** Each leg's start and end as `{ at, day }`: the instant, and the day it is on
 * where it happens. One time counts as both. */
const departure = (leg) =>
  leg.departs_at && { at: ms(leg.departs_at), day: localDay(leg.departs_at, leg.departs_utc_offset) }
const arrival = (leg) =>
  leg.arrives_at && { at: ms(leg.arrives_at), day: localDay(leg.arrives_at, leg.arrives_utc_offset) }
/** The day of the earliest (`sign` 1) or the latest (-1) of them, or null. */
const dayAt = (ends, sign) =>
  ends.filter(Boolean).reduce((best, end) => (!best || sign * (end.at - best.at) < 0 ? end : best), null)
    ?.day ?? null

/** Earliest of the given instants, as ms; null when none is set. */
function earliest(values) {
  const set = values.filter(Boolean).map(ms)
  return set.length ? Math.min(...set) : null
}

function latest(values) {
  const set = values.filter(Boolean).map(ms)
  return set.length ? Math.max(...set) : null
}

/**
 * "09/24" for a trip's first day, "09/24 – 09/28" across days; null when no
 * leg has a time. A leg with one time counts that time as both its ends.
 */
export function tripDateRange(trip) {
  const span = tripSpan(trip)
  if (span === null) return null
  const short = (day) => day.slice(5).replace('-', '/')
  const start = short(span.from)
  const end = short(span.to)
  return start === end ? start : `${start} – ${end}`
}

const DAY_MS = 86_400_000
const isMultiDay = (trip) => trip.shape === 'multi_day'
const midnight = (day) => ms(`${day}T00:00:00+08:00`)

/** A trip's start, for the dashboard's order: Day 1 at Taipei 00:00 on a 多日
 * trip, else its earliest departure; ms, or null. */
export const tripStart = (trip) =>
  isMultiDay(trip) ? midnight(trip.start_date) : earliest(trip.legs.map((leg) => leg.departs_at))

/** A trip's end, for 已結束: its latest arrival, else departure, ms, or null. A
 * 多日 trip lasts at least to the end of its last day. */
export function tripEnd(trip) {
  const last = latest(trip.legs.map(legEnd))
  return isMultiDay(trip) ? Math.max(midnight(trip.days.at(-1).date) + DAY_MS, last ?? 0) : last
}

/** The first and last day a trip covers, where it is then, `{ from, to }`, or null. */
export function tripSpan(trip) {
  const first = dayAt(trip.legs.map((leg) => departure(leg) || arrival(leg)), 1)
  const last = dayAt(trip.legs.map((leg) => arrival(leg) || departure(leg)), -1)
  if (isMultiDay(trip)) {
    const end = trip.days.at(-1).date
    return { from: trip.start_date, to: last !== null && last > end ? last : end }
  }
  // A flight over the date line can land on the day before it left.
  return first === null ? null : first <= last ? { from: first, to: last } : { from: last, to: first }
}

/** How many days a trip covers, both ends included; null with no dates. */
export function tripLength(trip) {
  const span = tripSpan(trip)
  return span && daysUntil(span.to, span.from) + 1
}

/** Whether a trip is on, on `today` (`YYYY-MM-DD`). */
export function isUnderWay(trip, today) {
  const span = tripSpan(trip)
  return span !== null && span.from <= today && today <= span.to
}

/** Beside a trip's dates: 今天 on its first day, 第 n 天 on a later one, 明天 or
 * `{n} 天後` before it; null once over or with no dates. */
export function tripCountdown(trip, today) {
  const span = tripSpan(trip)
  if (span === null || today > span.to) return null
  if (today > span.from) return `第 ${daysUntil(today, span.from) + 1} 天`
  return departureLabel(span.from, today)
}

/** The day a copy moves from: Day 1, or the earliest departure's; null
 * when there is neither. */
export function copyStart(trip) {
  if (isMultiDay(trip)) return trip.start_date
  return dayAt(trip.legs.map(departure), 1)
}

/**
 * Legs in the order they happen: by departure, a leg with none after every
 * leg with one, then by id - the server's own order.
 */
export function sortLegs(legs) {
  const key = (leg) => (leg.departs_at ? ms(leg.departs_at) : Infinity)
  return [...legs].sort((a, b) => {
    const ka = key(a)
    const kb = key(b)
    if (ka !== kb) return ka < kb ? -1 : 1
    return a.id - b.id
  })
}

/** Whether a backup goes between the same two places as its entry. */
export function samePlaces(backup, entry) {
  return backup.from_place === entry.from_place && backup.to_place === entry.to_place
}

/** A copy needs a start date only when there is a day to move from. */
export const needsStartDate = (trip) => copyStart(trip) !== null

/**
 * Whether a trip may be marked 已準備完成, and what is missing: tickets not
 * bought, and how many legs show a tick that is not ticked. The server decides
 * the same and refuses `done: true` otherwise (`trip_readiness` there).
 */
export function tripReadiness(trip) {
  const ticketsMissing = trip.ticket_status === 'not_bought'
  const untickedLegs = trip.legs.filter((leg) => untickedLabels(leg).length > 0).length
  return { ready: !ticketsMissing && untickedLegs === 0, ticketsMissing, untickedLegs }
}

/** Why 已準備完成 cannot be ticked yet, in a few words; null when it can. */
export function readinessHint({ ready, ticketsMissing, untickedLegs }) {
  if (ready) return null
  const parts = []
  if (ticketsMissing) parts.push('未買票')
  if (untickedLegs) parts.push('還有未完成的標籤')
  return parts.join('、')
}

/**
 * The badges a trip carries on the dashboard and the 行程 index: 已準備完成
 * or 未準備完成, then 已買票 or 未買票 (nothing for 無需買票), each
 * `{ label, missing }`: a missing one is shown in red. A 範本 has none - it is
 * only a starting point.
 */
export function readinessBadges(trip) {
  if (trip.kind === 'template') return []
  const badges = [
    { label: trip.done ? DONE_LABEL : NOT_DONE_LABEL, missing: !trip.done },
  ]
  if (trip.ticket_status !== 'not_needed') {
    badges.push({
      label: TICKET_STATUS_LABELS[trip.ticket_status],
      missing: trip.ticket_status === 'not_bought',
    })
  }
  return badges
}

/** One line per template leg whose packing list the copy did not carry. */
export function unlinkedNotice({ packing_list_name: list, ...entry }) {
  return `「${entryName(entry)}」在範本中連結了「${list}」，請自行連結打包清單。`
}

/** The first line with anything on it, for a one-line preview; null when none. */
export function firstLine(text) {
  if (!text) return null
  return text.split('\n').find((line) => line.trim()) ?? null
}

/**
 * One compact line for a leg on the 行程 index: route, departure, duration,
 * 車種. A leg with no departure shows its arrival instead, and one with
 * neither shows only the route.
 */
export function legSummary(leg) {
  const parts = [`${leg.from_place} → ${leg.to_place}`]
  if (leg.flexible_time) parts.push(FLEXIBLE_LABEL)
  else if (leg.departs_at) parts.push(formatLocal(leg.departs_at, leg.departs_utc_offset))
  else if (leg.arrives_at) parts.push(`抵達 ${formatLocal(leg.arrives_at, leg.arrives_utc_offset)}`)
  const duration = formatDuration(leg.departs_at, leg.arrives_at)
  if (duration && duration !== '0m') parts.push(duration)
  if (leg.service?.trim()) parts.push(leg.service.trim())
  return parts.join(' · ')
}
