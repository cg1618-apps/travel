/**
 * The remembered values for every label kind — category, bag, location and
 * ticket type: add, rename, prune.
 *
 * Renaming says how many items it will rewrite before it does, because these
 * are suggestions rather than references and a rename is a bulk edit of real
 * data wearing a tidy-up's clothes.
 *
 * One tab per kind, in the index tabs' look and with the tab in `?tab=` (the
 * first kind is the bare URL), so Back and a reload come back to it. The tab
 * bar is sticky: a long kind scrolls under it, and the other kinds stay one
 * tap away.
 *
 * The 備份 section sits at the bottom: it is the page's one action that is not
 * about labels, and the least often used.
 */

import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { endpoints } from '../api/endpoints'
import BackupSection from '../components/BackupSection'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { send, useApiMutation, useApiQuery } from '../hooks/useApiQuery'
import { LABEL_KIND_LABELS } from '../lib/labels'
import { OPTION_KINDS, kindFromSearch, optionCounts, searchForKind } from '../lib/options'

const KEY = ['label-options']

function Option({ option, onRename, onDelete }) {
  const [value, setValue] = useState(option.value)
  const changed = value.trim() && value !== option.value

  return (
    <li className="flex items-center gap-2 border-b border-border px-4 py-2 last:border-b-0">
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        aria-label={`重新命名「${option.value}」`}
        className="min-w-0 flex-1 rounded-md border border-border bg-canvas px-3 py-2 text-base"
      />
      <span className="w-20 shrink-0 text-right text-xs text-text-faint">
        用了 {option.usage_count} 次
      </span>
      {changed ? (
        <button
          type="button"
          onClick={() => onRename(option, value.trim())}
          className="rounded-md bg-brand px-3 text-sm text-on-brand"
        >
          改名
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onDelete(option)}
          aria-label={`從建議中移除「${option.value}」`}
          className="px-3 text-text-faint"
        >
          ✕
        </button>
      )}
    </li>
  )
}

/**
 * The kind tabs. Sticky on the outer box rather than the scroller: a sticky
 * element sticks to its nearest scrolling ancestor, and `overflow-x-auto` is
 * one, so the inner row would only ever stick inside itself. Nothing above it
 * on the page sets overflow, so the outer box sticks to the viewport; its
 * canvas background keeps the rows passing under it from showing through.
 */
function KindTabs({ active, counts, onSelect }) {
  return (
    <div className="sticky top-[var(--nav-h)] z-10 mt-4 bg-canvas pt-2">
      {/* The scroller and the baseline are two boxes, as in IndexTabs: the
          active tab's -mb-px overlaps the inner row's border, not a scroller's
          edge, so no vertical scrollbar appears. */}
      <div className="overflow-x-auto">
        <div role="tablist" className="flex min-w-max gap-1 border-b border-border px-4">
          {OPTION_KINDS.map((kind) => {
            const selected = kind === active
            return (
              <button
                key={kind}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onSelect(kind)}
                className={`-mb-px shrink-0 rounded-t-md border px-3 py-1.5 text-sm ${
                  selected
                    ? 'border-border border-b-surface bg-surface font-semibold text-text'
                    : 'border-transparent text-text-muted hover:text-text'
                }`}
              >
                {LABEL_KIND_LABELS[kind]}
                <span className="ml-1 text-xs font-normal tabular-nums text-text-faint">
                  {counts[kind]}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** A value before anything uses it. One that is already there is refused here,
 * and by the server's 409. */
function AddOption({ kind, options, onAdd }) {
  const [value, setValue] = useState('')
  const [problem, setProblem] = useState(null)
  const label = LABEL_KIND_LABELS[kind]
  const submit = async (event) => {
    event.preventDefault()
    const next = value.trim()
    if (!next) return
    if (options.some((row) => row.value === next)) {
      setProblem(`已經有「${next}」了。`)
      return
    }
    try {
      await onAdd({ kind, value: next })
      setValue('')
      setProblem(null)
    } catch (caught) {
      setProblem(caught.status === 409 ? `已經有「${next}」了。` : '新增失敗，請再試一次。')
    }
  }
  return (
    <form onSubmit={submit} className="border-b border-border px-4 py-3">
      <div className="flex items-center gap-2">
        <input
          value={value}
          onChange={(event) => setValue(event.target.value)}
          aria-label={`新增${label}`}
          placeholder={`新增${label}…`}
          className="min-w-0 flex-1 rounded-md border border-border bg-canvas px-3 py-2 text-base"
        />
        <button
          type="submit"
          disabled={!value.trim()}
          className="rounded-md bg-brand px-3 text-sm text-on-brand disabled:opacity-40"
        >
          新增
        </button>
      </div>
      {problem && (
        <p role="alert" className="m-0 mt-1 text-xs text-danger">
          {problem}
        </p>
      )}
    </form>
  )
}

function OptionPanel({ kind, options, onAdd, onRename, onDelete }) {
  return (
    <div role="tabpanel" className="bg-surface">
      <AddOption kind={kind} options={options} onAdd={onAdd} />
      {options.length === 0 ? (
        <EmptyState>還沒有任何值。在上面新增，或在清單、行程裡輸入過一次，它就會出現在這裡。</EmptyState>
      ) : (
        <ul className="m-0 list-none border-b border-border p-0">
          {options.map((option) => (
            <Option
              // Keyed by value as well as id so the input resets after a merge
              // replaces the row underneath it.
              key={`${option.id}-${option.value}`}
              option={option}
              onRename={onRename}
              onDelete={onDelete}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

export default function Options() {
  const options = useApiQuery(KEY, endpoints.labelOptions.index())
  const [notice, setNotice] = useState(null)
  const [params, setParams] = useSearchParams()
  const active = kindFromSearch(params.get('tab'))

  // Item queries are invalidated too: a rename rewrites the items themselves,
  // so a list left in the cache would still show the old spelling.
  const invalidate = [KEY, ['packing-list'], ['packing-lists']]

  const add = useApiMutation({
    invalidate: [KEY],
    mutationFn: (payload) => send(endpoints.labelOptions.index(), 'POST', payload),
  })

  const rename = useApiMutation({
    invalidate,
    mutationFn: ({ id, value }) =>
      send(endpoints.labelOptions.detail(id), 'PATCH', { value }),
  })

  const remove = useApiMutation({
    invalidate,
    mutationFn: (id) => send(endpoints.labelOptions.detail(id), 'DELETE'),
  })

  if (options.isLoading) return <LoadingState label="載入選項中…" />
  if (options.isError) return <ErrorState error={options.error} onRetry={options.refetch} />

  const onRename = (option, value) => {
    const collision = options.data.find(
      (row) => row.kind === option.kind && row.value === value,
    )
    setNotice(
      collision
        ? `已合併到「${value}」，改寫了 ${option.usage_count} 筆資料。`
        : `已改名，改寫了 ${option.usage_count} 筆資料。`,
    )
    rename.mutate({ id: option.id, value })
  }

  const ofActive = options.data.filter((row) => row.kind === active)

  return (
    <main className="mx-auto max-w-2xl pb-16">
      <div className="px-4 pt-6">
        <Link to="/lists" className="text-sm text-text-faint no-underline">
          ← 所有清單
        </Link>
        <h1 className="mt-2 mb-1 text-xl font-semibold">常用選項</h1>
        <p className="m-0 text-sm text-text-faint">
          類別、包包、取得地點和車票類型的建議值，輸入過的內容會自動記下來，也可以在這裡新增、改名或移除。移除建議值不會動到任何資料。
        </p>
      </div>

      {notice && (
        <p className="mx-4 mt-4 rounded-md bg-brand-soft px-3 py-2 text-sm text-brand">
          {notice}
        </p>
      )}

      <KindTabs
        active={active}
        counts={optionCounts(options.data)}
        onSelect={(kind) => setParams(searchForKind(kind), { replace: true })}
      />
      <OptionPanel
        key={active}
        kind={active}
        options={ofActive}
        onAdd={add.mutateAsync}
        onRename={onRename}
        onDelete={(option) => remove.mutate(option.id)}
      />

      <BackupSection />
    </main>
  )
}
