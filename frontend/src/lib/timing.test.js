import { describe, expect, test } from 'vitest'

import { TIMINGS, dateLabel, daysUntil, departureLabel } from './timing'

const DEPARTURE = '2026-10-10'

describe('daysUntil', () => {
  test('counts whole days forward', () => {
    expect(daysUntil(DEPARTURE, '2026-10-08')).toBe(2)
  })

  test('is zero on the day itself', () => {
    expect(daysUntil(DEPARTURE, '2026-10-10')).toBe(0)
  })

  test('goes negative once departure has passed', () => {
    expect(daysUntil(DEPARTURE, '2026-10-12')).toBe(-2)
  })

  test('is null when there is no departure date', () => {
    expect(daysUntil(null, '2026-10-08')).toBeNull()
  })

  test('crosses a month boundary correctly', () => {
    expect(daysUntil('2026-11-01', '2026-10-31')).toBe(1)
  })

  test('is not shifted by the local timezone', () => {
    // A bare YYYY-MM-DD parses as UTC while a full ISO timestamp parses as
    // local, so mixing the two moves dates by a day for most of the world.
    // Passing a real Date must agree with passing the string.
    expect(daysUntil(DEPARTURE, new Date(2026, 9, 8))).toBe(2)
  })
})

describe('TIMINGS', () => {
  test('is in escalating order, which is how the 打包時機 column sorts', () => {
    expect(TIMINGS).toEqual(['whenever', 'night_before', 'day_of', 'just_before'])
  })
})

describe('departureLabel', () => {
  test('says 今天 and 明天 on the two nearest days', () => {
    expect(departureLabel(DEPARTURE, '2026-10-10')).toBe('今天')
    expect(departureLabel(DEPARTURE, '2026-10-09')).toBe('明天')
  })

  test('counts days further out', () => {
    expect(departureLabel(DEPARTURE, '2026-10-01')).toBe('9 天後')
  })

  test('counts the days since once it has passed, and shows a dash with none', () => {
    expect(departureLabel(DEPARTURE, '2026-10-11')).toBe('1 天前')
    expect(departureLabel(null, '2026-10-11')).toBe('—')
  })
})

test('dateLabel names the year only when it is another one', () => {
  expect(dateLabel('2026-12-31', '2026-12-01')).toBe('12/31 Thu')
  expect(dateLabel('2027-01-16', '2026-12-31')).toBe('2027/01/16 Sat')
  expect(dateLabel(null, '2026-12-31')).toBe('—')
})
