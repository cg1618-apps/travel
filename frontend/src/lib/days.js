/**
 * The days of a 多日 trip. A date is a Taipei day written `YYYY-MM-DD`, as
 * everywhere here. The rules are the server's (`trip_days.py`); these decide
 * what to offer and what to say before asking it.
 */

import { LEG_LABELS } from './labels'
import { formatDuration, formatTaipei, taipeiInputValue, tripDateRange } from './trips'

const DAY_MS = 86_400_000
const utc = (date) => Date.parse(`${date}T00:00:00Z`)

export const addDays = (date, days) =>
  new Date(utc(date) + days * DAY_MS).toISOString().slice(0, 10)

/** Whole days from `from` to `to`. */
export const daysApart = (from, to) => Math.round((utc(to) - utc(from)) / DAY_MS)

const dateOf = (iso) => taipeiInputValue(iso).slice(0, 10)
const clockOf = (iso) => taipeiInputValue(iso).slice(11)
const shortDate = (date) => date.slice(5).replace('-', '/')

export const dayName = (day) => `Day ${day.position + 1}`

/** "Day 1 · Thu 09/24". */
export const dayHeading = (day) =>
  `${dayName(day)} · ${formatTaipei(`${day.date}T00:00:00+08:00`).slice(0, 9)}`

/**
 * What 目錄 lists: a 多日 trip's days or a round trip's two parts, each
 * `{ key, title, date }`. A part with no title is called 去程, 回程 or Day 1;
 * `date` is null on a part with no dated entry. Empty on a one-way trip.
 */
export function tripParts(trip) {
  if (trip.shape === 'multi_day') {
    return trip.days.map((day) => ({
      key: day.id,
      title: day.title ?? dayName(day),
      date: formatTaipei(`${day.date}T00:00:00+08:00`).slice(0, 9),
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

/** One line for a day on the 行程 index: "Day 1 09/24 · 抵達 · 6 項". */
export function daySummary(day, legs) {
  const count = legs.filter((leg) => leg.day_id === day.id).length
  return [`${dayName(day)} ${shortDate(day.date)}`, day.title, `${count} 項`]
    .filter(Boolean)
    .join(' · ')
}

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
 * When a new entry on this day starts, as an instant: when what comes before it
 * ends. That is the day's last end, or with `after` the last at or above that
 * entry. An entry that ends on a later day counts from its start; on a day with
 * nothing timed yet, an earlier day's sleep that ends on it counts. Null when
 * there is nothing to go by.
 */
export function nextStart(trip, day, after = null) {
  const entries = entriesOf(trip, day)
  const above = after ? entries.slice(0, entries.findIndex((entry) => entry.id === after.id) + 1) : entries
  const onDay = (iso) => iso && dateOf(iso) === day.date
  const ends = above
    .map((entry) => [entry.arrives_at, entry.departs_at].find(onDay))
    .filter(Boolean)
  const known = ends.length
    ? ends
    : trip.legs.filter((leg) => leg.day_id !== day.id).map((leg) => leg.arrives_at).filter(onDay)
  return known.reduce((last, iso) => (!last || new Date(iso) > new Date(last) ? iso : last), null)
}

/** "當天", "隔天", or the date: how an end is said beside the day it started on. */
export function endDayLabel(start, end) {
  const apart = daysApart(start, end)
  if (apart === 0) return '當天'
  return apart === 1 ? '隔天' : shortDate(end)
}

const END_DAYS = 14

/** The days an end may be given: the entry's own to two weeks on, and always
 * the one it already has. */
export function endDayChoices(start, current = start) {
  const last = Math.max(END_DAYS, daysApart(start, current))
  return Array.from({ length: last + 1 }, (_, index) => {
    const date = addDays(start, index)
    return { value: date, label: endDayLabel(start, date) }
  })
}

/**
 * An entry's times under its day's heading, so without the date:
 * "09:00 – 10:00 · 1h00m", "18:00 – 隔天 11:00", "09:00", "– 11:00". Only
 * transport says how long it takes. Null when it has no time.
 */
export function formatDayTimes(entry, date) {
  const { departs_at: departs, arrives_at: arrives } = entry
  if (!departs && !arrives) return null
  const same = departs && arrives && new Date(departs).getTime() === new Date(arrives).getTime()
  if (!arrives || same) return clockOf(departs)
  const endDate = dateOf(arrives)
  const end = endDate === date ? clockOf(arrives) : `${endDayLabel(date, endDate)} ${clockOf(arrives)}`
  if (!departs) return `– ${end}`
  const range = `${clockOf(departs)} – ${end}`
  return entry.entry_type === 'transport' ? `${range} · ${formatDuration(departs, arrives)}` : range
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
    .filter(({ leg, night }) => night > 1 && day.date < dateOf(leg.arrives_at))
}
