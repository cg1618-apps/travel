/**
 * An entry's start and end, read and written in Taipei time. Both optional.
 *
 * On a 多日 trip the day gives the date, so the start is a clock time and the
 * end a clock time and a day (當天, 隔天, ...). Anywhere else each is a date and
 * a time, and the end's date follows the start's (`endAfterStartDate`). Clock
 * times are 24-hour (`TimeInput`).
 */

import { useState } from 'react'

import { endDayChoices, formatDayTimes } from '../../lib/days'
import { TIME_LABELS, timesRefused } from '../../lib/entryTypes'
import {
  endAfterStartDate,
  joinTime,
  movedEnd,
  splitTime,
  startingTimes,
  timePayload,
  timesProblem,
} from '../../lib/times'
import { formatLegTimes } from '../../lib/trips'
import { TimeInput } from '../TimeInput'
import { Problem } from './parts'
import { editButton, hasStatus, inputClass, smallButton } from './shared'

/** Values are as `lib/times.js` holds them, '' for none. */
export function TimesInputs({ day = null, entryType = 'transport', ...times }) {
  return day ? (
    <DayTimesInputs date={day.date} entryType={entryType} {...times} />
  ) : (
    <DatedTimesInputs entryType={entryType} {...times} />
  )
}

/**
 * Choosing the start's date while the end has none gives the end the same one.
 * An end that has a time is not moved until 一起移 is pressed. That is asked
 * under the fields rather than in a dialog, because a date being typed is
 * several dates on the way.
 */
function DatedTimesInputs({ entryType, departs, arrives, onDeparts, onArrives }) {
  // How many days the end was after the start before the start's date moved;
  // null when there is nothing to offer.
  const [gap, setGap] = useState(null)
  const [startLabel, endLabel] = TIME_LABELS[entryType]
  const start = splitTime(departs)
  const end = splitTime(arrives)

  const setStartDate = (date) => {
    onDeparts(joinTime(date, start.clock))
    const next = endAfterStartDate(departs, arrives, date)
    onArrives(next.arrives)
    // The first change knows the distance; the ones after it start from a date
    // that has already moved.
    setGap(gap ?? next.gap)
  }
  const setEnd = (value) => {
    setGap(null)
    onArrives(value)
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
          onChange={(clock) => onDeparts(joinTime(start.date, clock))}
          className={inputClass}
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
          onChange={(clock) => onArrives(joinTime(end.date || (clock && start.date), clock))}
          className={inputClass}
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

function DayTimesInputs({ date, entryType, departs, arrives, onDeparts, onArrives }) {
  // Kept here so the day can be chosen before the clock time is.
  const [endDay, setEndDay] = useState(arrives ? arrives.slice(0, 10) : date)
  const [start, end] = TIME_LABELS[entryType]
  const on = (day, clock) => (clock ? `${day}T${clock}` : '')
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TimeInput
        ariaLabel={`${start}時間`}
        value={departs.slice(11)}
        onChange={(clock) => onDeparts(on(date, clock))}
        className={inputClass}
      />
      <span className="text-text-faint">→</span>
      <select
        aria-label={`${end}日`}
        value={endDay}
        onChange={(event) => {
          setEndDay(event.target.value)
          onArrives(on(event.target.value, arrives.slice(11)))
        }}
        className={inputClass}
      >
        {endDayChoices(date, endDay).map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <TimeInput
        ariaLabel={`${end}時間`}
        value={arrives.slice(11)}
        onChange={(clock) => onArrives(on(endDay, clock))}
        className={inputClass}
      />
    </div>
  )
}

function TimesEditor({ entry, day, onSave, onCancel, problem }) {
  const [initial] = useState(() => startingTimes(entry, { onDay: Boolean(day) }))
  const [departs, setDeparts] = useState(initial.departs)
  const [arrives, setArrives] = useState(initial.arrives)
  const [unfinished, setUnfinished] = useState(null)
  const save = () => {
    const refused = timesProblem(departs, arrives, entry.entry_type)
    setUnfinished(refused)
    if (!refused) onSave({ departs_at: timePayload(departs), arrives_at: timePayload(arrives) })
  }

  return (
    <div className="mt-1">
      <div className="flex flex-wrap items-center gap-2">
        <TimesInputs
          day={day}
          entryType={entry.entry_type}
          departs={departs}
          arrives={arrives}
          onDeparts={setDeparts}
          onArrives={setArrives}
        />
        <button
          type="button"
          onClick={save}
          className={smallButton}
        >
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

/** The times on a card, with a ✎ that opens them. `onSave` resolves or throws. */
export function EntryTimes({ entry, day = null, onSave }) {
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
        {times ? <span>{times}</span> : <span className="text-text-faint">未定時間</span>}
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
        <TimesEditor entry={entry} day={day} onSave={save} onCancel={close} problem={problem} />
      )}
    </>
  )
}
