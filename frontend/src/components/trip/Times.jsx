/**
 * An entry's start and end, each in its own UTC offset, or 彈性時間 instead of
 * both. All optional.
 *
 * On a 多日 trip the day gives the date, so the start is a clock time and the
 * end a clock time and a day (當天, 隔天, ...). An attached meal's start has a day
 * too: the breakfast after a sleep. Anywhere else each is a date and a time, and
 * the end's date follows the start's (`endAfterStartDate`). Clock times are
 * 24-hour (`TimeInput`).
 */

import { useState } from 'react'

import { endDayChoices, formatDayTimes } from '../../lib/days'
import { TIME_LABELS, timesRefused } from '../../lib/entryTypes'
import { FLEXIBLE_LABEL, NO_TIME_LABEL } from '../../lib/labels'
import {
  UTC_OFFSETS,
  endAfterStartDate,
  joinTime,
  movedEnd,
  splitTime,
  startingTimes,
  timesPayload,
  timesProblem,
  withEndOffset,
  withStartOffset,
} from '../../lib/times'
import { TAIPEI_OFFSET, formatLegTimes, offsetLabel } from '../../lib/trips'
import { TimeInput } from '../TimeInput'
import { Problem } from './parts'
import { editButton, hasStatus, inputClass, smallButton } from './shared'

function OffsetSelect({ label, value, onChange }) {
  return (
    <select
      aria-label={`${label}時區`}
      value={value ?? TAIPEI_OFFSET}
      onChange={(event) => onChange(Number(event.target.value))}
      className={`${inputClass} text-text-muted`}
    >
      {UTC_OFFSETS.map((offset) => (
        <option key={offset} value={offset}>
          {offsetLabel(offset)}
        </option>
      ))}
    </select>
  )
}

/** `times` is as `lib/times.js` holds them; `onChange` takes the next whole one. */
export function TimesInputs({ day = null, entryType = 'transport', attached = false, times, onChange }) {
  return (
    <div className="flex flex-col gap-2">
      <label className="flex items-center gap-1 self-start text-sm text-text-muted">
        <input
          type="checkbox"
          className="size-4"
          checked={times.flexible}
          onChange={(event) => onChange({ ...times, flexible: event.target.checked })}
        />
        {FLEXIBLE_LABEL}
      </label>
      {!times.flexible &&
        (day ? (
          <DayTimesInputs
            date={day.date}
            entryType={entryType}
            attached={attached}
            times={times}
            onChange={onChange}
          />
        ) : (
          <DatedTimesInputs entryType={entryType} times={times} onChange={onChange} />
        ))}
    </div>
  )
}

/**
 * Choosing the start's date while the end has none gives the end the same one.
 * An end that has a time is not moved until 一起移 is pressed. That is asked
 * under the fields rather than in a dialog, because a date being typed is
 * several dates on the way.
 */
function DatedTimesInputs({ entryType, times, onChange }) {
  // How many days the end was after the start before the start's date moved;
  // null when there is nothing to offer.
  const [gap, setGap] = useState(null)
  const { departs, arrives } = times
  const [startLabel, endLabel] = TIME_LABELS[entryType]
  const start = splitTime(departs)
  const end = splitTime(arrives)

  const setStartDate = (date) => {
    const next = endAfterStartDate(departs, arrives, date)
    onChange({ ...times, departs: joinTime(date, start.clock), arrives: next.arrives })
    // The first change knows the distance; the ones after it start from a date
    // that has already moved.
    setGap(gap ?? next.gap)
  }
  const setEnd = (value) => {
    setGap(null)
    onChange({ ...times, arrives: value })
  }
  const target = gap !== null && start.date && end.clock ? movedEnd(arrives, start.date, gap) : null

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          aria-label={`${startLabel}日期`}
          value={start.date}
          onChange={(event) => setStartDate(event.target.value)}
          className={inputClass}
        />
        <TimeInput
          ariaLabel={`${startLabel}時間`}
          value={start.clock}
          onChange={(clock) => onChange({ ...times, departs: joinTime(start.date, clock) })}
          className={inputClass}
        />
        <OffsetSelect
          label={startLabel}
          value={times.departsOffset}
          onChange={(offset) => onChange(withStartOffset(times, offset))}
        />
        <span className="text-text-faint">→</span>
        <input
          type="date"
          aria-label={`${endLabel}日期`}
          value={end.date}
          onChange={(event) => setEnd(joinTime(event.target.value, end.clock))}
          className={inputClass}
        />
        <TimeInput
          ariaLabel={`${endLabel}時間`}
          value={end.clock}
          // An end time with no date yet is on the start's day.
          onChange={(clock) =>
            onChange({ ...times, arrives: joinTime(end.date || (clock && start.date), clock) })
          }
          className={inputClass}
        />
        <OffsetSelect
          label={endLabel}
          value={times.arrivesOffset}
          onChange={(offset) => onChange(withEndOffset(times, offset))}
        />
      </div>
      {target && target !== arrives && (
        <div role="status" className="mt-2 flex flex-wrap items-center gap-2 text-sm text-text">
          <span>
            {endLabel}日期也一起移到 {splitTime(target).date.slice(5).replace('-', '/')}？
          </span>
          <button type="button" onClick={() => setEnd(target)} className={smallButton}>
            一起移
          </button>
          <button type="button" onClick={() => setGap(null)} className={smallButton}>
            不移
          </button>
        </div>
      )}
    </div>
  )
}

function DaySelect({ label, date, value, dayBefore, onChange }) {
  return (
    <select
      aria-label={`${label}日`}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={inputClass}
    >
      {endDayChoices(date, value, dayBefore).map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </select>
  )
}

function DayTimesInputs({ date, entryType, attached, times, onChange }) {
  const { departs, arrives } = times
  // Kept here so a day can be chosen before its clock time is.
  const [startDay, setStartDay] = useState(departs ? departs.slice(0, 10) : date)
  const [endDay, setEndDay] = useState(arrives ? arrives.slice(0, 10) : startDay)
  const [start, end] = TIME_LABELS[entryType]
  const on = (day, clock) => (clock ? `${day}T${clock}` : '')
  const pickStartDay = (day) => {
    const next = { ...times, departs: on(day, departs.slice(11)) }
    // An end with nothing typed is on the start's day.
    if (!arrives) setEndDay(day)
    setStartDay(day)
    onChange(next)
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {attached && <DaySelect label={start} date={date} value={startDay} onChange={pickStartDay} />}
      <TimeInput
        ariaLabel={`${start}時間`}
        value={departs.slice(11)}
        onChange={(clock) => onChange({ ...times, departs: on(startDay, clock) })}
        className={inputClass}
      />
      <OffsetSelect
        label={start}
        value={times.departsOffset}
        onChange={(offset) => onChange(withStartOffset(times, offset))}
      />
      <span className="text-text-faint">→</span>
      <DaySelect
        label={end}
        date={date}
        value={endDay}
        dayBefore={times.departsOffset !== times.arrivesOffset}
        onChange={(day) => {
          setEndDay(day)
          onChange({ ...times, arrives: on(day, arrives.slice(11)) })
        }}
      />
      <TimeInput
        ariaLabel={`${end}時間`}
        value={arrives.slice(11)}
        onChange={(clock) => onChange({ ...times, arrives: on(endDay, clock) })}
        className={inputClass}
      />
      <OffsetSelect
        label={end}
        value={times.arrivesOffset}
        onChange={(offset) => onChange(withEndOffset(times, offset))}
      />
    </div>
  )
}

function TimesEditor({ entry, day, attached, onSave, onCancel, problem }) {
  const [times, setTimes] = useState(() => startingTimes(entry, { onDay: Boolean(day) }))
  const [unfinished, setUnfinished] = useState(null)
  const save = () => {
    const refused = timesProblem(times, entry.entry_type)
    setUnfinished(refused)
    if (!refused) onSave(timesPayload(times))
  }

  return (
    <div className="mt-1">
      <TimesInputs
        day={day}
        entryType={entry.entry_type}
        attached={attached}
        times={times}
        onChange={setTimes}
      />
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={save} className={smallButton}>
          儲存
        </button>
        <button type="button" onClick={onCancel} className={smallButton}>
          取消
        </button>
      </div>
      <Problem>{unfinished ?? problem}</Problem>
    </div>
  )
}

/** The times on a card, else 彈性時間 or 未定時間, with a ✎ that opens them. `onSave` resolves or throws. */
export function EntryTimes({ entry, day = null, attached = false, onSave }) {
  const [editing, setEditing] = useState(false)
  const [problem, setProblem] = useState(null)
  const times = day ? formatDayTimes(entry, day.date) : formatLegTimes(entry)

  const close = () => {
    setEditing(false)
    setProblem(null)
  }
  const save = async (changes) => {
    try {
      await onSave(changes)
      close()
    } catch (caught) {
      setProblem(hasStatus(caught, 422) ? timesRefused(entry.entry_type) : '發生錯誤')
    }
  }

  return (
    <>
      <p className="m-0 flex items-center gap-1 text-sm text-text-muted">
        {times || entry.flexible_time ? (
          <span>{times ?? FLEXIBLE_LABEL}</span>
        ) : (
          <span className="text-text-faint">{NO_TIME_LABEL}</span>
        )}
        <button
          type="button"
          aria-label="編輯時間"
          onClick={() => setEditing(!editing)}
          className={editButton}
          style={{ minHeight: 0 }}
        >
          ✎
        </button>
      </p>
      {editing && (
        <TimesEditor
          entry={entry}
          day={day}
          attached={attached}
          onSave={save}
          onCancel={close}
          problem={problem}
        />
      )}
    </>
  )
}
