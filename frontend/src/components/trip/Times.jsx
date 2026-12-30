/**
 * An entry's start and end, read and written in Taipei time. Both optional.
 *
 * On a 多日 trip the day gives the date, so the start is a clock time and the
 * end a clock time and a day (當天, 隔天, ...). Anywhere else each is a date and
 * a time.
 */

import { useState } from 'react'

import { endDayChoices, formatDayTimes } from '../../lib/days'
import { TIME_LABELS, timesRefused } from '../../lib/entryTypes'
import { fillArrival, formatLegTimes } from '../../lib/trips'
import { Problem } from './parts'
import { editButton, hasStatus, inputClass, smallButton, timePayload, timeValue } from './shared'

/** Values are `YYYY-MM-DDTHH:MM` in both forms, '' for none. */
export function TimesInputs({ day = null, entryType = 'transport', ...times }) {
  return day ? (
    <DayTimesInputs date={day.date} entryType={entryType} {...times} />
  ) : (
    <DatedTimesInputs {...times} />
  )
}

/** Choosing a departure while the arrival is empty fills the arrival with it,
 * as the server would on save. */
function DatedTimesInputs({ departs, arrives, onDeparts, onArrives }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        type="datetime-local"
        aria-label="出發時間"
        value={departs}
        onChange={(event) => {
          onDeparts(event.target.value)
          onArrives(fillArrival(event.target.value, arrives))
        }}
        className={inputClass}
      />
      <span className="text-text-faint">→</span>
      <input
        type="datetime-local"
        aria-label="抵達時間"
        value={arrives}
        onChange={(event) => onArrives(event.target.value)}
        className={inputClass}
      />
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
      <input
        type="time"
        aria-label={`${start}時間`}
        value={departs.slice(11)}
        onChange={(event) => onDeparts(on(date, event.target.value))}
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
      <input
        type="time"
        aria-label={`${end}時間`}
        value={arrives.slice(11)}
        onChange={(event) => onArrives(on(endDay, event.target.value))}
        className={inputClass}
      />
    </div>
  )
}

function TimesEditor({ entry, day, onSave, onCancel, problem }) {
  const [departs, setDeparts] = useState(timeValue(entry.departs_at))
  // An arrival equal to the departure is the server's fill, not something
  // anyone typed: under a day it opens empty, so a later start is not refused.
  const filled = day && entry.departs_at && entry.arrives_at === entry.departs_at
  const [arrives, setArrives] = useState(filled ? '' : timeValue(entry.arrives_at))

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
          onClick={() =>
            onSave({ departs_at: timePayload(departs), arrives_at: timePayload(arrives) })
          }
          className={smallButton}
        >
          儲存
        </button>
        <button type="button" onClick={onCancel} className={smallButton}>
          取消
        </button>
      </div>
      <Problem>{problem}</Problem>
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
