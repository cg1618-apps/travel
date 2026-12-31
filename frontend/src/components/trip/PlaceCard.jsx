/**
 * A 景點, a 用餐 or a 住宿: its card, its 備案 and attached meals, and the form
 * that adds one. Off a 多日 trip there is only 用餐, attached to a 交通.
 */

import { useState } from 'react'

import { required } from '../../lib/cells'
import {
  NAME_LABELS,
  NEW_PLACE_FIELDS,
  PLACE_FIELDS,
  PLACE_FIELD_LABELS,
  mealsAfterDelete,
  timesRefused,
} from '../../lib/entryTypes'
import { ENTRY_TYPE_LABELS, MEAL_TYPES, MEAL_TYPE_LABELS } from '../../lib/labels'
import { parseWholeNumber } from '../../lib/numbers'
import { NO_TIMES, startingTimes, timesPayload, timesProblem } from '../../lib/times'
import { SelectCell, TextAreaCell, TextCell } from '../Cell'
import { ConfirmDialog } from '../ConfirmDialog'
import { LinksField } from '../LinkRows'
import { PriceCell } from '../PriceCell'
import { Backups, BookingCode, EntryMenu, Field, PackingListLink, Problem } from './parts'
import { hasStatus, inputClass, smallButton } from './shared'
import { EntryTimes, TimesInputs } from './Times'

/** '' stands for no 類型, as SelectCell's convention has it. */
const MEAL_TYPE_OPTIONS = ['', ...MEAL_TYPES]
const mealTypeLabels = (none) => ({ '': none, ...MEAL_TYPE_LABELS })

/** One of the kind's own fields on a card, as the cell that field needs. */
function PlaceFieldCell({ leg, field, patch }) {
  const label = PLACE_FIELD_LABELS[field]
  const commit = (value) => patch({ [field]: value })
  if (field === 'price') return <PriceCell price={leg.price} onCommit={commit} />
  if (field === 'content') {
    return <TextAreaCell value={leg.content} placeholder="—" ariaLabel={label} onCommit={commit} />
  }
  if (field === 'meal_type') {
    return (
      <SelectCell
        value={leg.meal_type}
        options={MEAL_TYPE_OPTIONS}
        labels={mealTypeLabels('—')}
        ariaLabel={label}
        onCommit={commit}
      />
    )
  }
  return <TextCell value={leg[field]} placeholder="—" onCommit={commit} />
}

/**
 * The meals attached to an entry, each its own card, and + 附加用餐. On a 多日
 * trip one can be taken out again, to a place of its own in the day.
 */
export function AttachedMeals({ leg, day, actions }) {
  return (
    <section aria-label="附加用餐" className="mt-3 flex flex-col gap-2 border-l-2 border-brand pl-3">
      {leg.meals.map((meal) => (
        <PlaceCard
          key={meal.id}
          leg={meal}
          day={day}
          attached
          menuActions={
            day
              ? [
                  {
                    label: '取消附加',
                    onSelect: () =>
                      actions.patchLeg.mutate({ id: meal.id, changes: { attached_to_id: null } }),
                  },
                ]
              : []
          }
          actions={actions}
        />
      ))}
      <AddPlace
        label="+ 附加用餐"
        entryType="meal"
        day={day}
        attached
        onAdd={(payload) =>
          actions.addLeg.mutateAsync({
            tripId: leg.trip_id,
            payload: { ...payload, attached_to_id: leg.id },
          })
        }
      />
    </section>
  )
}

/** The same card for an entry, for an `attached` meal and, with `backupNumber`, for
 * one of its 備案, which has no packing list, backups or meals of its own. */
export function PlaceCard({
  leg,
  backupNumber = null,
  day = null,
  attached = false,
  handle = null,
  menuActions = [],
  actions,
}) {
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
              placeholder={NAME_LABELS[leg.entry_type]}
              onCommit={required((place) => patch({ place }))}
            />
          </h3>
          <EntryTimes entry={leg} day={day} attached={attached} onSave={patchAsync} />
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
            <PlaceFieldCell leg={leg} field={field} patch={patch} />
          </Field>
        ))}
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
          {leg.entry_type !== 'meal' && <AttachedMeals leg={leg} day={day} actions={actions} />}
          <Backups leg={leg}>
            {(backup, number) => (
              <PlaceCard
                key={backup.id}
                leg={backup}
                backupNumber={number}
                day={day}
                attached={attached}
                actions={actions}
              />
            )}
            <AddPlace
              label="+ 新增備案"
              entryType={leg.entry_type}
              day={day}
              attached={attached}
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
              : `這個${kind}和它的備案會一起刪除，連結的打包清單不受影響。${mealsAfterDelete(leg, day)}`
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

/** One of the kind's fields in the form that adds an entry. */
function NewField({ field, value, onChange }) {
  const label = PLACE_FIELD_LABELS[field]
  if (field === 'meal_type') {
    return (
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      >
        {MEAL_TYPE_OPTIONS.map((option) => (
          <option key={option} value={option}>
            {mealTypeLabels(label)[option]}
          </option>
        ))}
      </select>
    )
  }
  return (
    <input
      aria-label={label}
      placeholder={label}
      inputMode={field === 'price' ? 'numeric' : undefined}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={`${inputClass} w-28`}
    />
  )
}

/**
 * 地點 or 標題, then the times and what `NEW_PLACE_FIELDS` asks for, all optional.
 * 訂房代碼, 內容, 同行, 備註 and 連結 are filled in on the card. `starting` is the
 * times the form opens with: the entry's own on + 新增備案, else the end of what
 * comes before. With `onClose` the form is open from the start,
 * and its owner takes it away.
 */
export function AddPlace({
  entryType,
  label,
  day = null,
  attached = false,
  starting = NO_TIMES,
  onAdd,
  onClose = null,
}) {
  const [open, setOpen] = useState(Boolean(onClose))
  const [place, setPlace] = useState('')
  const [times, setTimes] = useState(starting)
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
    const unfinished = timesProblem(times, entryType)
    if (unfinished) {
      setProblem(unfinished)
      return
    }
    const payload = {
      entry_type: entryType,
      place: place.trim(),
      ...timesPayload(times),
    }
    for (const field of NEW_PLACE_FIELDS[entryType]) payload[field] = values[field]?.trim() || null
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
          setTimes(starting)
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
        aria-label={NAME_LABELS[entryType]}
        placeholder={`${ENTRY_TYPE_LABELS[entryType]}${NAME_LABELS[entryType]}`}
        value={place}
        onChange={(event) => setPlace(event.target.value)}
        className={`${inputClass} w-full sm:w-72`}
      />
      <div className="mt-2">
        <TimesInputs
          day={day}
          entryType={entryType}
          attached={attached}
          times={times}
          onChange={setTimes}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {NEW_PLACE_FIELDS[entryType].map((field) => (
          <NewField
            key={field}
            field={field}
            value={values[field] ?? ''}
            onChange={(value) => setValues({ ...values, [field]: value })}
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
