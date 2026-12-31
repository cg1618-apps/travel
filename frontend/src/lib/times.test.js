import { describe, expect, it } from 'vitest'

import {
  HOURS, MINUTES, endAfterStartDate, movedEnd, parseClock, startingTimes, timePayload, timesProblem,
} from './times'

it('lists each hour and minute once, 00 first', () => {
  expect([HOURS[0], HOURS.at(-1), HOURS.length]).toEqual(['00', '23', 24])
  expect([MINUTES[0], MINUTES.at(-1), MINUTES.length]).toEqual(['00', '59', 60])
})

describe('parseClock', () => {
  it.each([['9:30', '09:30'], ['930', '09:30'], ['1830', '18:30'], ['9', '09:00'], ['18', '18:00'],
    ['18：05', '18:05'], [' ', '']])('reads %s as %s', (typed, clock) => {
    expect(parseClock(typed)).toBe(clock)
  })
  it.each(['24:00', '12:60', 'x', '12:'])('refuses %s', (typed) => {
    expect(parseClock(typed)).toBeUndefined()
  })
})

describe('endAfterStartDate', () => {
  it('gives an end with no date the start’s', () => {
    expect(endAfterStartDate('', '', '2026-10-01')).toEqual({ arrives: '2026-10-01T', gap: null })
  })
  it('moves an end that has no clock time by itself, keeping its distance', () => {
    expect(endAfterStartDate('2026-10-01T', '2026-10-02T', '2026-10-05').arrives).toBe('2026-10-06T')
  })
  it('leaves a set end alone and says how far apart they were', () => {
    expect(endAfterStartDate('2026-10-01T23:00', '2026-10-02T01:00', '2026-10-05')).toEqual({
      arrives: '2026-10-02T01:00', gap: 1,
    })
    expect(movedEnd('2026-10-02T01:00', '2026-10-05', 1)).toBe('2026-10-06T01:00')
  })
  it('has no distance to keep when the start had no date', () => {
    expect(endAfterStartDate('', '2026-10-02T01:00', '2026-10-05').gap).toBeNull()
  })
  it('takes its own fill back when the start date is cleared', () => {
    expect(endAfterStartDate('2026-10-01T', '2026-10-01T', '').arrives).toBe('')
  })
})

describe('startingTimes', () => {
  const at = (clock) => `2026-10-01T${clock}:00+08:00`
  it('carries both times', () => {
    expect(startingTimes({ departs_at: at('09:00'), arrives_at: at('11:00') })).toEqual({
      departs: '2026-10-01T09:00', arrives: '2026-10-01T11:00',
    })
  })
  it('leaves out the clock time of an end that is only the server’s fill', () => {
    const filled = { departs_at: at('09:00'), arrives_at: at('09:00') }
    expect(startingTimes(filled).arrives).toBe('2026-10-01T')
    expect(startingTimes(filled, { onDay: true }).arrives).toBe('')
  })
})

describe('timesProblem', () => {
  it('wants both halves of a start, and of an end that is not the fill', () => {
    expect(timesProblem('2026-10-01T', '2026-10-01T')).toBe('出發要有日期和時間')
    expect(timesProblem('2026-10-01T09:00', '2026-10-02T')).toBe('抵達要有日期和時間')
    expect(timesProblem('2026-10-01T09:00', 'T11:00')).toBe('抵達要有日期和時間')
    expect(timesProblem('2026-10-01T09:00', '2026-10-01T')).toBeNull()
    expect(timesProblem('', '')).toBeNull()
  })
})

it('sends a half-filled time as none', () => {
  expect(timePayload('2026-10-01T')).toBeNull()
  expect(timePayload('2026-10-01T09:30')).toBe('2026-10-01T09:30:00+08:00')
})
