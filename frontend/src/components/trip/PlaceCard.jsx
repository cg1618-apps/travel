/** A 景點, a 用餐 or a 住宿 on a 多日 trip: its card, its 備案, and the form that adds one. */

import { useState } from 'react'

import { required } from '../../lib/cells'
import { HAS_CONTENT, PLACE_FIELDS, PLACE_FIELD_LABELS, timesRefused } from '../../lib/entryTypes'
import { ENTRY_TYPE_LABELS } from '../../lib/labels'
import { parseWholeNumber } from '../../lib/numbers'
import { NO_TIMES, startingTimes, timePayload, timesProblem } from '../../lib/times'
import { TextAreaCell, TextCell } from '../Cell'
import { ConfirmDialog } from '../ConfirmDialog'
import { LinksField } from '../LinkRows'
import { PriceCell } from '../PriceCell'
import { Backups, BookingCode, EntryMenu, Field, PackingListLink, Problem } from './parts'
import { hasStatus, inputClass, smallButton } from './shared'
import { EntryTimes, TimesInputs } from './Times'

/** The same card for an entry and, with `backupNumber`, for one of its 備案,
 * which has no packing list and no backups of its own. */
export function PlaceCard({ leg, backupNumber = null, day, handle = null, menuActions = [], actions }) {
  const [promoteProblem, setPromoteProblem] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const isBackup = backupNumber !== null
  const kind = ENTRY_TYPE_LABELS[leg.entry_type]
  const patch = (changes) => actions.patchLeg.mutate({ id: leg.id, changes })
  const patchAsync = (changes) => actions.patchLeg.mutateAsync({ id: leg.id, changes })

  const promote = async () => {
    try {
      await actions.promoteLeg.mutateAsync(leg.id)
      setPromoteProblem(null)
    } catch {
      setPromoteProblem('發生錯誤')
    }
  }

  return (
    <article className="rounded-md border border-border bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        {handle}
        <div className="min-w-0 flex-1">
          {isBackup && (
            <p className="m-0 text-xs font-semibold text-text-muted">備案 {backupNumber}</p>
          )}
          <h3 className="m-0 text-lg font-semibold">
            <TextCell
              value={leg.place}
              placeholder="地點"
              onCommit={required((place) => patch({ place }))}
            />
          </h3>
          <EntryTimes entry={leg} day={day} onSave={patchAsync} />
          <Problem>{promoteProblem}</Problem>
        </div>
        <span className="shrink-0 rounded-sm bg-surface-2 px-2 text-xs text-text-muted">{kind}</span>
        <EntryMenu
          leg={leg}
          leading={menuActions}
          deleteLabel={isBackup ? '刪除備案' : `刪除這個${kind}`}
          onPatch={patch}
          onPromote={isBackup ? promote : null}
          onDelete={() => setConfirming(true)}
        />
      </div>

      {leg.entry_type === 'lodging' && (
        <div className="mt-2">
          <BookingCode
            code={leg.booking_code}
            label="訂房代碼"
            onCommit={(booking_code) => patch({ booking_code })}
          />
        </div>
      )}
      <dl className="m-0 mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {PLACE_FIELDS[leg.entry_type].map((field) => (
          <Field key={field} label={PLACE_FIELD_LABELS[field]}>
            {field === 'price' ? (
              <PriceCell price={leg.price} onCommit={(price) => patch({ price })} />
            ) : (
              <TextCell
                value={leg[field]}
                placeholder="—"
                onCommit={(value) => patch({ [field]: value })}
              />
            )}
          </Field>
        ))}
        {HAS_CONTENT.includes(leg.entry_type) && (
          <Field label="內容">
            <TextAreaCell
              value={leg.content}
              placeholder="—"
              ariaLabel="內容"
              onCommit={(content) => patch({ content })}
            />
          </Field>
        )}
        <Field label="備註">
          <TextAreaCell
            value={leg.notes}
            placeholder="—"
            ariaLabel="備註"
            onCommit={(notes) => patch({ notes })}
          />
        </Field>
        <Field label="連結">
          <LinksField links={leg.links} onSave={(links) => patchAsync({ links })} />
        </Field>
      </dl>

      {!isBackup && (
        <>
          <div className="mt-2">
            <PackingListLink leg={leg} onLink={(packing_list_id) => patchAsync({ packing_list_id })} />
          </div>
          <Backups leg={leg}>
            {(backup, number) => (
              <PlaceCard
                key={backup.id}
                leg={backup}
                backupNumber={number}
                day={day}
                actions={actions}
              />
            )}
            <AddPlace
              label="+ 新增備案"
              entryType={leg.entry_type}
              day={day}
              starting={startingTimes(leg, { onDay: Boolean(day) })}
              onAdd={(payload) => actions.addBackup.mutateAsync({ legId: leg.id, payload })}
            />
          </Backups>
        </>
      )}

      {confirming && (
        <ConfirmDialog
          title={`刪除「${leg.place}」？`}
          body={
            isBackup
              ? `這個備案會刪除，原本的${kind}不受影響。`
              : `這個${kind}和它的備案會一起刪除，連結的打包清單不受影響。`
          }
          confirmLabel="刪除"
          onConfirm={() => {
            setConfirming(false)
            actions.deleteLeg.mutate(leg.id)
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </article>
  )
}

/**
 * 地點, then the times and the kind's own fields, all optional. 訂房代碼,
 * 內容, 備註 and 連結 are filled in on the card, as on 交通. `starting` is the
 * times the form opens with: the entry's own on + 新增備案, else the end of what
 * comes before. With `onClose` the form is open from the start,
 * and its owner takes it away.
 */
export function AddPlace({ entryType, label, day, starting = NO_TIMES, onAdd, onClose = null }) {
  const [open, setOpen] = useState(Boolean(onClose))
  const [place, setPlace] = useState('')
  const [departs, setDeparts] = useState(starting.departs)
  const [arrives, setArrives] = useState(starting.arrives)
  const [values, setValues] = useState({})
  const [problem, setProblem] = useState(null)
  const ready = Boolean(place.trim())

  const reset = () => {
    setPlace('')
    setValues({})
    setProblem(null)
    if (onClose) onClose()
    else setOpen(false)
  }

  const submit = async () => {
    if (!ready) return
    const unfinished = timesProblem(departs, arrives, entryType)
    if (unfinished) {
      setProblem(unfinished)
      return
    }
    const payload = {
      entry_type: entryType,
      place: place.trim(),
      departs_at: timePayload(departs),
      arrives_at: timePayload(arrives),
    }
    for (const field of PLACE_FIELDS[entryType]) payload[field] = values[field]?.trim() || null
    if (payload.price) {
      payload.price = parseWholeNumber(payload.price)
      if (payload.price === undefined) {
        setProblem('價錢要是整數')
        return
      }
    }
    try {
      await onAdd(payload)
      reset()
    } catch (caught) {
      setProblem(hasStatus(caught, 422) ? timesRefused(entryType) : '發生錯誤')
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setDeparts(starting.departs)
          setArrives(starting.arrives)
          setOpen(true)
        }}
        className={`${smallButton} self-start`}
      >
        {label}
      </button>
    )
  }
  return (
    <div className="w-full rounded-md border border-dashed border-border-strong p-3">
      <input
        autoFocus
        aria-label="地點"
        placeholder={`${ENTRY_TYPE_LABELS[entryType]}地點`}
        value={place}
        onChange={(event) => setPlace(event.target.value)}
        className={`${inputClass} w-full sm:w-72`}
      />
      <div className="mt-2">
        <TimesInputs
          day={day}
          entryType={entryType}
          departs={departs}
          arrives={arrives}
          onDeparts={setDeparts}
          onArrives={setArrives}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {PLACE_FIELDS[entryType].map((field) => (
          <input
            key={field}
            aria-label={PLACE_FIELD_LABELS[field]}
            placeholder={PLACE_FIELD_LABELS[field]}
            inputMode={field === 'price' ? 'numeric' : undefined}
            value={values[field] ?? ''}
            onChange={(event) => setValues({ ...values, [field]: event.target.value })}
            className={`${inputClass} w-28`}
          />
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" disabled={!ready} onClick={submit} className={`${smallButton} disabled:opacity-40`}>
          新增
        </button>
        <button type="button" onClick={reset} className={smallButton}>
          取消
        </button>
      </div>
      <Problem>{problem}</Problem>
    </div>
  )
}
