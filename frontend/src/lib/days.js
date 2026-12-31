/**
 * The days of a 多日 trip. A date is a Taipei day written `YYYY-MM-DD`, as
 * everywhere here. The rules are the server's (`trip_days.py`); these decide
 * what to offer and what to say before asking it.
 */

import { LEG_LABELS } from './labels'
import { formatDuration, formatTaipei, localValue, offsetNote, tripDateRange } from './trips'

const DAY_MS = 86_400_000
const utc = (date) => Date.parse(`${date}T00:00:00Z`)

export const addDays = (date, days) =>
  new Date(utc(date) + days * DAY_MS).toISOString().slice(0, 10)

/** Whole days from `from` to `to`. */
export const daysApart = (from, to) => Math.round((utc(to) - utc(from)) / DAY_MS)

/** An entry's start or end where it happens: `{ at, offset, date, clock, note }`,
 * the note naming its UTC offset when it is not Taiwan's. Null when it has none. */
function timeOf(entry, side) {
  const at = entry[`${side}_at`]
  if (!at) return null
  const offset = entry[`${side}_utc_offset`] ?? null
  const [date, clock] = localValue(at, offset).split('T')
  return { at, offset, date, clock, note: offsetNote(offset) }
}
const shortDate = (date) => date.slice(5).replace('-', '/')

export const dayName = (day) => `Day ${day.position + 1}`

/** "Day 1 · Thu 09/24". */
export const dayHeading = (day) =>
  `${dayName(day)} · ${formatTaipei(`${day.date}T00:00:00+08:00`).slice(0, 9)}`

/**
 * What 目錄 lists: a 多日 trip's days or a round trip's two parts, each
 * `{ key, title, date }`. A part with no title is called 去程, 回程 or Day 1, and
 * a day with one says which day it is before its date; `date` is null on a part with no dated entry. Empty on a one-way trip.
 */
export function tripParts(trip) {
  if (trip.shape === 'multi_day') {
    return trip.days.map((day) => ({
      key: day.id,
      title: day.title ?? dayName(day),
      date: day.title ? dayHeading(day) : dayHeading(day).split(' · ')[1],
    }))
  }
  if (trip.shape !== 'round_trip') return []
  return ['outbound', 'return'].map((section) => ({
    key: section,
    title: trip[`${section}_title`] ?? LEG_LABELS[section],
    // An entry with no section is in 去程, as on the page.
    date: tripDateRange({ legs: trip.legs.filter((leg) => (leg.section ?? 'outbound') === section) }),
  }))
}

/** One line for a day on the 行程 index: "Day 1 09/24 · 抵達". */
export const daySummary = (day) =>
  [`${dayName(day)} ${shortDate(day.date)}`, day.title].filter(Boolean).join(' · ')

/** A day's entries in the order they were put in. */
export const entriesOf = (trip, day) =>
  trip.legs.filter((leg) => leg.day_id === day.id).sort((a, b) => a.position - b.position)

/** Whether the timed entries read in time order; untimed ones may be anywhere. */
export function keepsTimeOrder(entries) {
  const times = entries
    .map((entry) => entry.departs_at ?? entry.arrives_at)
    .filter(Boolean)
    .map((iso) => new Date(iso).getTime())
  return times.every((time, index) => index === 0 || times[index - 1] <= time)
}

/** `list` with the row at `from` moved to `to`. */
export function moved(list, from, to) {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/**
 * When a new entry on this day starts, as `{ at, offset }`: when what comes before
 * it ends, on that clock. That is the day's last end, or with `after` the last at or above that
 * entry. An entry that ends on a later day counts from its start; on a day with
 * nothing timed yet, an earlier day's sleep that ends on it counts. Null when
 * there is nothing to go by.
 */
export function nextStart(trip, day, after = null) {
  const entries = entriesOf(trip, day)
  const above = after ? entries.slice(0, entries.findIndex((entry) => entry.id === after.id) + 1) : entries
  const onDay = (time) => time?.date === day.date
  const ends = above
    .map((entry) => [timeOf(entry, 'arrives'), timeOf(entry, 'departs')].find(onDay))
    .filter(Boolean)
  const known = ends.length
    ? ends
    : trip.legs.filter((leg) => leg.day_id !== day.id).map((leg) => timeOf(leg, 'arrives')).filter(onDay)
  const last = known.reduce((a, b) => (!a || new Date(b.at) > new Date(a.at) ? b : a), null)
  return last && { at: last.at, offset: last.offset }
}

/**
 * What a meal on this day can be attached to: the day's other entries, and an
 * earlier day's that ends on it - the sleep before a breakfast, a night train.
 */
export function attachTargets(trip, day) {
  const dates = new Map(trip.days.map((row) => [row.id, row.date]))
  return trip.legs.filter(
    (leg) =>
      leg.entry_type !== 'meal' &&
      (leg.day_id === day.id ||
        (dates.get(leg.day_id) < day.date && timeOf(leg, 'arrives')?.date === day.date)),
  )
}

/** "當天", "隔天", "前一天" or the date: how an end is said beside the day it
 * started on. The day before is a flight over the date line. */
export function endDayLabel(start, end) {
  const apart = daysApart(start, end)
  if (apart === 0) return '當天'
  if (apart === -1) return '前一天'
  return apart === 1 ? '隔天' : shortDate(end)
}

const END_DAYS = 14

/** The days an end may be given: the entry's own to two weeks on, the day before
 * when `dayBefore`, and always the one it already has. */
export function endDayChoices(start, current = start, dayBefore = false) {
  const apart = daysApart(start, current)
  const first = Math.min(dayBefore ? -1 : 0, apart)
  const last = Math.max(END_DAYS, apart)
  return Array.from({ length: last - first + 1 }, (_, index) => {
    const date = addDays(start, first + index)
    return { value: date, label: endDayLabel(start, date) }
  })
}

/**
 * An entry's times under its day's heading, so without the date:
 * "09:00 – 10:00 · 1h00m", "18:00 – 隔天 11:00", "09:00", "– 11:00". Only
 * transport says how long it takes. An attached meal's start may be on a later
 * day, and says so. An offset both ends share is named once. Null when it has no
 * time.
 */
export function formatDayTimes(entry, date) {
  const departs = timeOf(entry, 'departs')
  const arrives = timeOf(entry, 'arrives')
  if (!departs && !arrives) return null
  const said = (time, beside, note = time.note) =>
    `${time.date === beside ? '' : `${endDayLabel(date, time.date)} `}${time.clock}${note}`
  const same = departs && arrives && new Date(departs.at).getTime() === new Date(arrives.at).getTime()
  if (!arrives || same) return said(departs, date)
  if (!departs) return `– ${said(arrives, date)}`
  const shared = departs.note === arrives.note
  const range = `${said(departs, date, shared ? '' : departs.note)} – ${said(arrives, departs.date)}`
  return entry.entry_type === 'transport' ? `${range} · ${formatDuration(departs.at, arrives.at)}` : range
}

/**
 * The sleeps of earlier days that still cover this day's night, each with
 * which night it is: a stay is entered once, on the day it starts.
 */
export function laterNights(trip, day) {
  const dates = new Map(trip.days.map((row) => [row.id, row.date]))
  return trip.legs
    .filter((leg) => leg.entry_type === 'lodging' && leg.arrives_at && dates.has(leg.day_id))
    .map((leg) => ({ leg, night: daysApart(dates.get(leg.day_id), day.date) + 1 }))
    .filter(({ leg, night }) => night > 1 && day.date < timeOf(leg, 'arrives').date)
}
