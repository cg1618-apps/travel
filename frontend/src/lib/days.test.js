import { addDays, attachTargets, dayHeading, daySummary, endDayChoices, entriesOf, formatDayTimes, keepsTimeOrder, laterNights, moved, nextStart, tripParts } from './days'
import { formatLegTimes } from './trips'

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
  expect(daySummary(DAYS[0])).toBe('Day 1 12/30 · 抵達')
  expect(daySummary(DAYS[1])).toBe('Day 2 12/31')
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

describe('nextStart', () => {
  const at = (date, clock) => `2026-12-${date}T${clock}:00+08:00`
  const days = [{ id: 1, date: '2026-12-20' }, { id: 2, date: '2026-12-21' }]
  const leg = (id, day_id, position, departs_at, arrives_at) => ({ id, day_id, position, departs_at, arrives_at })
  const train = leg(1, 1, 0, at(20, '09:00'), at(20, '10:00'))
  const museum = leg(2, 1, 1, null, null)
  const hotel = leg(3, 1, 2, at(20, '18:00'), at(21, '11:00'))

  it('is the last end on the day', () => {
    const lunch = leg(4, 1, 1, at(20, '12:00'), at(20, '13:00'))
    expect(nextStart({ legs: [train, lunch, museum] }, days[0]).at).toBe(at(20, '13:00'))
  })
  it('counts an entry that ends on a later day from its start', () => {
    expect(nextStart({ legs: [train, museum, hotel] }, days[0]).at).toBe(at(20, '18:00'))
  })
  it('looks only at what is above an entry it goes below', () => {
    expect(nextStart({ legs: [train, museum, hotel] }, days[0], museum).at).toBe(at(20, '10:00'))
  })
  it('takes the checkout of an earlier sleep on a day with no times', () => {
    expect(nextStart({ legs: [train, hotel] }, days[1]).at).toBe(at(21, '11:00'))
    expect(nextStart({ legs: [train] }, days[1])).toBeNull()
  })
})

describe('tripParts', () => {
  it('names a day or a part by its title, else by what it is, with its date', () => {
    const days = [
      { id: 7, position: 0, date: '2026-12-20', title: '抵達' },
      { id: 8, position: 1, date: '2026-12-21', title: null },
    ]
    expect(tripParts({ shape: 'multi_day', days, legs: [] })).toEqual([
      { key: 7, title: '抵達', date: 'Day 1 · Sun 12/20' },
      { key: 8, title: 'Day 2', date: 'Mon 12/21' },
    ])
    const legs = [{ section: 'return', departs_at: '2026-12-22T09:00:00+08:00', arrives_at: null }]
    const round = { shape: 'round_trip', outbound_title: '去東京', return_title: null, legs }
    expect(tripParts(round)).toEqual([
      { key: 'outbound', title: '去東京', date: null },
      { key: 'return', title: '回程', date: '12/22' },
    ])
  })
  it('is empty on a one-way trip', () => {
    expect(tripParts({ shape: 'one_way', legs: [] })).toEqual([])
  })
})

describe('an entry written in another UTC offset', () => {
  // 00:30 on the 31st at UTC+9 is 23:30 on the 30th in Taiwan.
  const flight = entry(1, {
    entry_type: 'transport', departs_at: '2026-12-31T00:30:00+09:00', departs_utc_offset: 540,
    arrives_at: at(31, '03:30'),
  })
  it('reads on its own clock, naming the offset', () => {
    expect(formatDayTimes(flight, '2026-12-31')).toBe('00:30 (UTC+9) – 03:30 · 4h00m')
  })
  it('hands its clock on to what is added after it', () => {
    const landed = { ...flight, arrives_at: '2026-12-31T05:00:00+09:00', arrives_utc_offset: 540 }
    const trip = { days: DAYS, legs: [{ ...landed, day_id: 2 }] }
    expect(nextStart(trip, DAYS[1])).toEqual({ at: landed.arrives_at, offset: 540 })
  })
  it('can end on the day before', () => {
    const labels = endDayChoices('2026-12-30', '2026-12-30', true).map((choice) => choice.label)
    expect(labels.slice(0, 3)).toEqual(['前一天', '當天', '隔天'])
    expect(endDayChoices('2026-12-30', '2026-12-29')[0].label).toBe('前一天')
  })
})

it('says when an attached meal is on a later day than its entry', () => {
  const breakfast = { entry_type: 'meal', departs_at: at(31, '08:00'), arrives_at: at(31, '09:00') }
  expect(formatDayTimes(breakfast, '2026-12-30')).toBe('隔天 08:00 – 09:00')
})

it("offers a meal the day's entries and the sleep that ends on it, never another meal", () => {
  const legs = [
    entry(1, { entry_type: 'lodging', departs_at: at(30, '18:00'), arrives_at: at(31, '11:00') }),
    entry(2),
    entry(3, { day_id: 2 }),
    entry(4, { day_id: 2, entry_type: 'meal' }),
  ]
  expect(attachTargets({ days: DAYS, legs }, DAYS[1]).map((leg) => leg.id)).toEqual([1, 3])
})

it('names an offset both ends share once', () => {
  const dinner = {
    entry_type: 'meal', departs_at: at(30, '17:00'), arrives_at: at(30, '18:00'),
    departs_utc_offset: 540, arrives_utc_offset: 540,
  }
  expect(formatDayTimes(dinner, '2026-12-30')).toBe('18:00 – 19:00 (UTC+9)')
  expect(formatLegTimes({ ...dinner })).toBe('Wed 12/30 18:00 – 19:00 (UTC+9) · 1h00m')
})
