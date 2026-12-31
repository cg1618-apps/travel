/**
 * A 24-hour clock time, `HH:MM` or `''`.
 *
 * The browser's own `<input type="time">` follows the device's locale into
 * AM/PM and spins its columns round past 59, and neither can be turned off.
 * This is a text field that takes "9:30" or "930", with a list of 00–23 and one
 * of 00–59 under it, each starting at 00 and ending at its last. On a touch
 * screen the lists are the keyboard.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { HOURS, MINUTES, parseClock } from '../lib/times'

const ROW_PX = 32
const PANEL_PX = 152
// How many rows stay above the chosen one when the list opens on it.
const ROWS_ABOVE = 2

function Column({ values, chosen, label, onPick }) {
  const list = useRef(null)
  useLayoutEffect(() => {
    const index = values.indexOf(chosen)
    list.current.scrollTop = Math.max(0, (index - ROWS_ABOVE) * ROW_PX)
    // Only as the list opens: a pick must not move it under the finger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div
      ref={list}
      role="listbox"
      aria-label={label}
      className="h-56 flex-1 overflow-y-auto overscroll-contain"
    >
      {values.map((value) => (
        <button
          key={value}
          type="button"
          role="option"
          tabIndex={-1}
          aria-selected={value === chosen}
          // Keeps the focus, and so the open panel, on the field.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(value)}
          className={`block w-full text-center text-sm tabular-nums ${
            value === chosen ? 'bg-brand text-on-brand' : 'text-text hover:bg-surface-2'
          }`}
          style={{ height: ROW_PX, minHeight: 0 }}
        >
          {value}
        </button>
      ))}
    </div>
  )
}

export function TimeInput({ value, onChange, ariaLabel, className = '' }) {
  const box = useRef(null)
  const [open, setOpen] = useState(false)
  const [alignRight, setAlignRight] = useState(false)
  // What is being typed; null while the field shows `value`.
  const [typed, setTyped] = useState(null)
  const [hour = '', minute = ''] = value.split(':')

  useEffect(() => {
    if (!open) return undefined
    const close = (event) => {
      if (!box.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const show = () => {
    const { left } = box.current.getBoundingClientRect()
    setAlignRight(left + PANEL_PX > document.documentElement.clientWidth)
    setOpen(true)
  }
  const type = (text) => {
    setTyped(text)
    // A whole time counts at once; "9" may be the start of "9:30", so it waits.
    if (text === '' || /^\d{1,2}[:：]\d{2}$/.test(text)) {
      const clock = parseClock(text)
      if (clock !== undefined) onChange(clock)
    }
  }
  const settle = () => {
    const clock = typed === null ? undefined : parseClock(typed)
    if (clock !== undefined && clock !== value) onChange(clock)
    setTyped(null)
  }
  const pick = (next) => {
    setTyped(null)
    onChange(next)
  }

  return (
    <span ref={box} className="relative inline-block">
      <input
        type="text"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        placeholder="--:--"
        autoComplete="off"
        inputMode={window.matchMedia?.('(pointer: coarse)')?.matches ? 'none' : 'numeric'}
        value={typed ?? value}
        onFocus={show}
        onClick={show}
        onChange={(event) => type(event.target.value)}
        onBlur={(event) => {
          settle()
          // Tab moved on. A press on the list's own scrollbar has no target.
          if (event.relatedTarget && !box.current.contains(event.relatedTarget)) setOpen(false)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            settle()
            setOpen(false)
          }
          if (event.key === 'Escape' && open) {
            event.stopPropagation()
            setTyped(null)
            setOpen(false)
          }
        }}
        className={`${className} w-20 text-center tabular-nums`}
      />
      {open && (
        <div
          className={`absolute top-full z-20 mt-1 rounded-md border border-border-strong bg-surface shadow-lg ${
            alignRight ? 'right-0' : 'left-0'
          }`}
          style={{ width: PANEL_PX }}
        >
          <div className="flex divide-x divide-border">
            <Column
              values={HOURS}
              chosen={hour}
              label={`${ariaLabel}：時`}
              onPick={(next) => pick(`${next}:${minute || '00'}`)}
            />
            <Column
              values={MINUTES}
              chosen={minute}
              label={`${ariaLabel}：分`}
              onPick={(next) => {
                pick(`${hour || '00'}:${next}`)
                // The minute is the last thing to choose, once there is an hour.
                if (hour) setOpen(false)
              }}
            />
          </div>
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              pick('')
              setOpen(false)
            }}
            className="w-full border-t border-border text-sm text-text-muted"
            style={{ minHeight: 32 }}
          >
            清除
          </button>
        </div>
      )}
    </span>
  )
}
