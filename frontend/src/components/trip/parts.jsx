/** The parts every trip entry's card is made of, whatever the entry is. */

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { endpoints } from '../../api/endpoints'
import { useApiQuery } from '../../hooks/useApiQuery'
import { keysFor } from '../../lib/keys'
import { linkChoices, linkLabel } from '../../lib/kinds'
import { editButton, hasStatus, inputClass } from './shared'

const COPIED_MS = 2000

export function Field({ label, children }) {
  return (
    <>
      <dt className="self-center text-sm text-text-muted">{label}</dt>
      <dd className="m-0 min-w-0">{children}</dd>
    </>
  )
}

export function Problem({ children }) {
  if (!children) return null
  return (
    <p role="alert" className="m-0 mt-1 text-xs text-danger">
      {children}
    </p>
  )
}

/**
 * 訂票代碼 (訂單編號 on 開車 and 腳踏車): tap to copy, ✎ to edit. The clipboard
 * can refuse, so that is handled.
 */
export function BookingCode({ code, label, onCommit }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(null)
  const timer = useRef(null)

  useEffect(() => () => clearTimeout(timer.current), [])

  const flash = (message) => {
    setCopied(message)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(null), COPIED_MS)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      flash('已複製')
    } catch {
      flash('無法複製')
    }
  }

  const finish = (save) => {
    setEditing(false)
    const next = text.trim() || null
    if (save && next !== code) onCommit(next)
  }

  if (editing) {
    return (
      <input
        autoFocus
        aria-label={label}
        value={text}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={keysFor(
          () => finish(true),
          () => finish(false),
        )}
        className={`${inputClass} w-full font-mono text-2xl tracking-widest`}
      />
    )
  }
  return (
    <div className="flex items-center gap-1">
      {code ? (
        <button
          type="button"
          onClick={copy}
          title="點一下複製"
          className="flex-1 rounded-md border border-border-strong bg-surface-2 px-3 py-2 text-left font-mono text-2xl tracking-widest text-text"
        >
          {code}
          {copied && (
            <span role="status" className="ml-3 font-sans text-sm tracking-normal text-brand">
              {copied}
            </span>
          )}
        </button>
      ) : (
        <span className="flex-1 text-sm text-text-faint">沒有{label}</span>
      )}
      <button
        type="button"
        aria-label={`編輯${label}`}
        onClick={() => {
          setText(code ?? '')
          setEditing(true)
        }}
        className={editButton}
        style={{ minHeight: 0 }}
      >
        ✎
      </button>
    </div>
  )
}

/** The link to a packing list, and a select to move it. */
export function PackingListLink({ leg, onLink }) {
  const [editing, setEditing] = useState(false)
  const [problem, setProblem] = useState(null)
  const lists = useApiQuery(['packing-lists'], endpoints.packingLists.index(), {
    enabled: editing,
  })

  const choices = lists.data ? linkChoices(lists.data, leg.packing_list_id) : []

  const choose = async (value) => {
    try {
      await onLink(value === '' ? null : Number(value))
      setProblem(null)
      setEditing(false)
    } catch (caught) {
      setProblem(hasStatus(caught, 409) ? '這份清單已經連到別的行程段' : '發生錯誤')
    }
  }

  return (
    <div className="text-sm">
      <div className="flex items-center gap-1">
        {leg.packing_list_id ? (
          <Link to={`/lists/${leg.packing_list_id}`} className="text-brand">
            打包清單：{leg.packing_list_name}
          </Link>
        ) : (
          <span className="text-text-faint">打包清單：未連結</span>
        )}
        <button
          type="button"
          aria-label="編輯打包清單"
          onClick={() => setEditing(!editing)}
          className={editButton}
          style={{ minHeight: 0 }}
        >
          ✎
        </button>
      </div>
      {editing && (
        <select
          aria-label="連結的打包清單"
          value={leg.packing_list_id ?? ''}
          onChange={(event) => choose(event.target.value)}
          disabled={!lists.data}
          className={`${inputClass} mt-1 w-full sm:w-72`}
        >
          <option value="">（不連結）</option>
          {choices.map((list) => (
            <option key={list.id} value={list.id}>
              {linkLabel(list)}
            </option>
          ))}
        </select>
      )}
      <Problem>{problem}</Problem>
    </div>
  )
}
