/**
 * Links: the rows they are edited in, and the field that shows them under a
 * 備註. Each is an address with an optional title, shown instead of it, and
 * they are ordered with ↑ / ↓. A 筆記's form (`NoteEditor`) uses the same rows.
 */

import { useState } from 'react'

import { hasTitleWithoutUrl, linkRowsOf, linksPayload, moveBy, noteLinkText } from '../lib/transport'

const inputClass = 'rounded-md border border-border bg-canvas px-2 py-1.5 text-sm text-text min-w-0'
const smallButton = 'rounded-md border border-border-strong px-3 text-sm text-text-muted'
const iconButton = 'px-2 text-text-faint hover:text-text disabled:opacity-30'

export function LinkRows({ links, onChange }) {
  const setLink = (key, changes) =>
    onChange(links.map((link) => (link.key === key ? { ...link, ...changes } : link)))
  const addLink = () => {
    const key = Math.max(-1, ...links.map((link) => link.key)) + 1
    onChange([...links, { key, url: '', title: '' }])
  }
  return (
    <>
      {links.map((link, index) => (
        <div key={link.key} className="flex flex-wrap items-center gap-1">
          <input
            aria-label={`連結 ${index + 1} 標題`}
            placeholder="連結標題（可不填）"
            value={link.title}
            onChange={(event) => setLink(link.key, { title: event.target.value })}
            className={`${inputClass} w-full sm:w-44`}
          />
          <input
            type="url"
            aria-label={`連結 ${index + 1}`}
            placeholder="https://"
            value={link.url}
            onChange={(event) => setLink(link.key, { url: event.target.value })}
            className={`${inputClass} min-w-0 flex-1`}
          />
          <button
            type="button"
            aria-label={`連結 ${index + 1} 上移`}
            disabled={index === 0}
            onClick={() => onChange(moveBy(links, index, -1))}
            className={iconButton}
            style={{ minHeight: 0 }}
          >
            ↑
          </button>
          <button
            type="button"
            aria-label={`連結 ${index + 1} 下移`}
            disabled={index === links.length - 1}
            onClick={() => onChange(moveBy(links, index, 1))}
            className={iconButton}
            style={{ minHeight: 0 }}
          >
            ↓
          </button>
          <button
            type="button"
            aria-label={`移除連結 ${index + 1}`}
            onClick={() => onChange(links.filter((other) => other.key !== link.key))}
            className={iconButton}
            style={{ minHeight: 0 }}
          >
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={addLink}
        className="self-start text-sm text-brand"
        style={{ minHeight: 0 }}
      >
        + 新增連結
      </button>
    </>
  )
}

function LinksForm({ links, onSave, onClose }) {
  const [rows, setRows] = useState(() => linkRowsOf(links))
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const untitled = hasTitleWithoutUrl(rows)
  const save = async () => {
    setPending(true)
    try {
      await onSave(linksPayload(rows))
      onClose()
    } catch {
      setFailed(true)
      setPending(false)
    }
  }
  return (
    <div className="my-1 flex flex-col gap-2 rounded-md border border-dashed border-border-strong p-3">
      <LinkRows links={rows} onChange={setRows} />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={untitled || pending}
          onClick={save}
          className={`${smallButton} disabled:opacity-40`}
        >
          儲存
        </button>
        <button type="button" onClick={onClose} className={smallButton}>
          取消
        </button>
      </div>
      {untitled && <p className="m-0 text-xs text-text-faint">有標題的連結需要網址。</p>}
      {failed && (
        <p role="alert" className="m-0 text-xs text-danger">
          無法儲存連結，請再試一次。
        </p>
      )}
    </div>
  )
}

/** `onSave` takes the whole new list, and resolves or throws. */
export function LinksField({ links, onSave }) {
  const [editing, setEditing] = useState(false)
  if (editing) return <LinksForm links={links} onSave={onSave} onClose={() => setEditing(false)} />
  if (!links?.length) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="px-2 py-1 text-left text-sm text-text-faint"
        style={{ minHeight: 0 }}
      >
        + 連結
      </button>
    )
  }
  return (
    <div className="flex items-start gap-1 px-2 py-1 text-sm">
      <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
        {links.map((link, index) => (
          <a
            // A link may appear twice; its place keeps the key unique.
            key={`${index}-${link.url}`}
            href={link.url}
            target="_blank"
            rel="noreferrer"
            title={link.url}
            className="max-w-full truncate text-brand"
          >
            {noteLinkText(link)}
          </a>
        ))}
      </div>
      <button
        type="button"
        aria-label="編輯連結"
        onClick={() => setEditing(true)}
        className="px-1 text-xs text-text-faint hover:text-text"
        style={{ minHeight: 0 }}
      >
        ✎
      </button>
    </div>
  )
}
