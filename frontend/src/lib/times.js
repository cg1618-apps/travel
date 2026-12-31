/**
 * A start and an end as the forms hold them: `YYYY-MM-DDTHH:MM`, `''` for
 * none, or one half alone (`2026-10-01T`, `T09:30`) while it is being filled.
 */

import { addDays, daysApart } from './days'
import { TIME_LABELS } from './entryTypes'
import { fromTaipeiInput, taipeiInputValue } from './trips'

const pad = (number) => String(number).padStart(2, '0')

/** 00–23 and 00–59, each once and in order: the picker never wraps round. */
export const HOURS = Array.from({ length: 24 }, (_, hour) => pad(hour))
export const MINUTES = Array.from({ length: 60 }, (_, minute) => pad(minute))

/** A typed clock time as `HH:MM`: "9:30", "930", "0930", "9". '' for nothing
 * typed, undefined for something that is not a time. */
export function parseClock(text) {
  const typed = text.trim().replace('：', ':')
  if (!typed) return ''
  const [, hour, minute = '0'] =
    typed.match(/^(\d{1,2}):(\d{1,2})$/) ?? typed.match(/^(\d{1,2})(\d{2})?$/) ?? []
  if (hour === undefined || Number(hour) > 23 || Number(minute) > 59) return undefined
  return `${pad(Number(hour))}:${pad(Number(minute))}`
}

export function splitTime(value) {
  const [date = '', clock = ''] = value.split('T')
  return { date, clock }
}

/** What a form with nothing to go by opens with. */
export const NO_TIMES = { departs: '', arrives: '' }

export const joinTime = (date, clock) => (date || clock ? `${date}T${clock}` : '')

/** An instant as a form holds it, and back; a half-filled one is no time. */
export const timeValue = (iso) => (iso ? taipeiInputValue(iso) : '')
export function timePayload(value) {
  const { date, clock } = splitTime(value)
  return date && clock ? fromTaipeiInput(value) : null
}

/**
 * What a form opens with for an entry that has times. An end equal to the
 * start is the server's fill, not something anyone typed, so its clock time is
 * left out and a later start is not refused.
 */
export function startingTimes(entry, { onDay = false } = {}) {
  const departs = timeValue(entry.departs_at)
  const arrives = timeValue(entry.arrives_at)
  if (!departs || arrives !== departs) return { departs, arrives }
  return { departs, arrives: onDay ? '' : joinTime(splitTime(departs).date, '') }
}

/**
 * The end after the start's date is changed from `departs`'s to `date`.
 *
 * An end with no clock time follows by itself: with no date it takes the
 * start's, otherwise it keeps its distance. One with a clock time is somebody's,
 * so it is left alone and `gap` - the days it was after the start - is returned
 * for the form to offer the move.
 */
export function endAfterStartDate(departs, arrives, date) {
  const before = splitTime(departs).date
  const end = splitTime(arrives)
  const gap = before && end.date ? daysApart(before, end.date) : null
  if (end.clock) return { arrives, gap: gap !== null && gap >= 0 ? gap : null }
  if (!date) return { arrives: '', gap: null }
  return { arrives: joinTime(addDays(date, Math.max(gap ?? 0, 0)), ''), gap: null }
}

/** The end moved to `gap` days after `date`, keeping its clock time. */
export const movedEnd = (arrives, date, gap) => joinTime(addDays(date, gap), splitTime(arrives).clock)

/** Why these times cannot be saved yet, or null. An end left at the start's
 * date with no clock time is only the form's fill, so it is no end at all. */
export function timesProblem(departs, arrives, entryType = 'transport') {
  const [startLabel, endLabel] = TIME_LABELS[entryType]
  const start = splitTime(departs)
  const end = splitTime(arrives)
  if (Boolean(start.date) !== Boolean(start.clock)) return `${startLabel}要有日期和時間`
  if (end.clock ? !end.date : end.date && end.date !== start.date) return `${endLabel}要有日期和時間`
  return null
}
