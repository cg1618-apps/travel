import {
  addDays,
  dayHeading,
  daySummary,
  endDayChoices,
  entriesOf,
  formatDayTimes,
  keepsTimeOrder,
  laterNights,
  moved,
} from './days'

const at = (day, clock) => `2026-12-${day}T${clock}:00+08:00`
const entry = (id, fields = {}) => ({
  id, day_id: 1, position: id, entry_type: 'spot', departs_at: null, arrives_at: null, ...fields,
})
const DAYS = [
  { id: 1, position: 0, date: '2026-12-30', title: '抵達' },
  { id: 2, position: 1, date: '2026-12-31', title: null },
  { id: 3, position: 2, date: '2027-01-01', title: null },
]

it('counts days across a year end', () => {
  expect(addDays('2026-12-30', 2)).toBe('2027-01-01')
})

it('names a day with its Taipei weekday', () => {
  expect(dayHeading(DAYS[0])).toBe('Day 1 · Wed 12/30')
})

it('sums a day up in one line, with a title only when it has one', () => {
  const legs = [entry(1), entry(2), entry(3, { day_id: 2 })]
  expect(daySummary(DAYS[0], legs)).toBe('Day 1 12/30 · 抵達 · 2 項')
  expect(daySummary(DAYS[1], legs)).toBe('Day 2 12/31 · 1 項')
})

it("reads a day's entries by position", () => {
  const legs = [entry(1, { position: 1 }), entry(2, { position: 0 }), entry(3, { day_id: 2 })]
  expect(entriesOf({ legs }, DAYS[0]).map((leg) => leg.id)).toEqual([2, 1])
})

it('lets an untimed entry go anywhere and a timed one only in time order', () => {
  const day = [entry(1, { departs_at: at(30, '09:00') }), entry(2), entry(3, { arrives_at: at(30, '12:00') })]
  expect(keepsTimeOrder(moved(day, 1, 0))).toBe(true)
  expect(keepsTimeOrder(moved(day, 1, 2))).toBe(true)
  expect(keepsTimeOrder(moved(day, 0, 1))).toBe(true)
  expect(keepsTimeOrder(moved(day, 0, 2))).toBe(false)
})

it('offers the end days by name, and always the one already set', () => {
  const choices = endDayChoices('2026-12-30')
  expect(choices.slice(0, 3).map((c) => c.label)).toEqual(['當天', '隔天', '01/01'])
  expect(endDayChoices('2026-12-30', '2027-01-30').at(-1).value).toBe('2027-01-30')
})

describe('formatDayTimes', () => {
  const times = (departs_at, arrives_at, entry_type = 'spot') =>
    formatDayTimes({ departs_at, arrives_at, entry_type }, '2026-12-30')
  it('leaves the date out', () => {
    expect(times(at(30, '09:00'), at(30, '10:00'))).toBe('09:00 – 10:00')
    expect(times(at(30, '09:00'), at(30, '10:00'), 'transport')).toBe('09:00 – 10:00 · 1h00m')
    expect(times(at(30, '18:00'), at(31, '11:00'), 'lodging')).toBe('18:00 – 隔天 11:00')
  })
  it('copes with one end, equal ends and none', () => {
    expect(times(at(30, '09:00'), null)).toBe('09:00')
    expect(times(at(30, '09:00'), at(30, '09:00'), 'transport')).toBe('09:00')
    expect(times(null, at(30, '11:00'))).toBe('– 11:00')
    expect(times(null, null)).toBeNull()
  })
})

it('repeats a sleep on its later nights, not on the day it ends', () => {
  const hotel = entry(1, {
    entry_type: 'lodging', departs_at: at(30, '18:00'), arrives_at: '2027-01-01T11:00:00+08:00',
  })
  const trip = { days: DAYS, legs: [hotel, entry(2, { arrives_at: '2027-01-01T11:00:00+08:00' })] }
  expect(DAYS.map((day) => laterNights(trip, day).map((n) => n.night))).toEqual([[], [2], []])
})
