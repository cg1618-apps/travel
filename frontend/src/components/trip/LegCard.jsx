/**
 * A transport entry: its card, its 備案, and the forms that add either.
 * What a card shows follows its 類型 (`lib/legTypes.js`).
 */

import { useState } from 'react'

import { required } from '../../lib/cells'
import { RIDE_TYPE_LABELS, TRANSPORT_TYPES, TRANSPORT_TYPE_LABELS } from '../../lib/labels'
import {
  RIDE_TYPES,
  TICKS,
  defaultFlags,
  fieldLabel,
  fieldsFor,
  flagField,
  flagLabel,
  shows,
  tickLabel,
  toggleableFlags,
} from '../../lib/legTypes'
import { timesRefused } from '../../lib/entryTypes'
import { parseWholeNumber } from '../../lib/numbers'
import { NO_TIMES, startingTimes, timePayload, timesProblem } from '../../lib/times'
import { samePlaces } from '../../lib/trips'
import { SelectCell, TextAreaCell, TextCell } from '../Cell'
import { Combobox } from '../Combobox'
import { ConfirmDialog } from '../ConfirmDialog'
import { LinksField } from '../LinkRows'
import { PriceCell } from '../PriceCell'
import { Backups, BookingCode, EntryMenu, Field, PackingListLink, Problem } from './parts'
import { editButton, hasStatus, inputClass, smallButton } from './shared'
import { EntryTimes, TimesInputs } from './Times'

/** '' stands for no ride type, as SelectCell's convention has it. */
const rideTypeOptions = (type) => ['', ...(RIDE_TYPES[type] ?? [])]
const RIDE_TYPE_OPTION_LABELS = { '': '—', ...RIDE_TYPE_LABELS }

/** One of the type's fields on a card, as the cell that field needs. */
function LegFieldCell({ leg, field, ticketTypes, patch }) {
  const value = leg[field] ?? null
  const commit = (next) => patch({ [field]: next })
  if (field === 'price') return <PriceCell price={value} onCommit={commit} />
  if (field === 'ride_type') {
    return (
      <SelectCell
        value={value}
        options={rideTypeOptions(leg.transport_type)}
        labels={RIDE_TYPE_OPTION_LABELS}
        ariaLabel={fieldLabel(leg.transport_type, field)}
        onCommit={commit}
      />
    )
  }
  return (
    <TextCell
      value={value}
      placeholder="—"
      options={field === 'ticket_type' ? ticketTypes : []}
      onCommit={commit}
    />
  )
}

/** The 類型 select, used on a card and first in the add form. */
function TypeSelect({ value, onChange, placeholder, autoFocus = false, className = '' }) {
  return (
    <select
      autoFocus={autoFocus}
      aria-label="類型"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={`${inputClass} ${className}`}
    >
      {placeholder && (
        <option value="" disabled>
          {placeholder}
        </option>
      )}
      {TRANSPORT_TYPES.map((type) => (
        <option key={type} value={type}>
          {TRANSPORT_TYPE_LABELS[type]}
        </option>
      ))}
    </select>
  )
}

/**
 * One entry, or with `backupNumber` one of an entry's 備案: the same card,
 * without what only an entry has - a section to move between, a packing list
 * and backups of its own. A backup going between the same two places as its
 * `entry` keeps them out of the way until its ✎ opens them.
 *
 * On a 多日 trip `day` is the day it is on, `handle` the grip it is dragged by
 * and `menuActions` what its ⋯ offers first.
 */
export function LegCard({
  leg,
  roundTrip = false,
  backupNumber = null,
  entry = null,
  day = null,
  handle = null,
  menuActions = [],
  ticketTypes,
  actions,
}) {
  const isBackup = backupNumber !== null
  const [editingPlaces, setEditingPlaces] = useState(false)
  const [promoteProblem, setPromoteProblem] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const type = leg.transport_type
  const placesRepeat = isBackup && samePlaces(leg, entry)
  const patch = (changes) => actions.patchLeg.mutate({ id: leg.id, changes })
  const patchAsync = (changes) => actions.patchLeg.mutateAsync({ id: leg.id, changes })
  const fields = fieldsFor(type)
  const ticks = TICKS.filter((tick) => shows(leg, tick))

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
            <p className="m-0 flex items-center gap-1 text-xs font-semibold text-text-muted">
              備案 {backupNumber}
              {placesRepeat && (
                <button
                  type="button"
                  aria-label="編輯起點終點"
                  aria-pressed={editingPlaces}
                  onClick={() => setEditingPlaces(!editingPlaces)}
                  className={editButton}
                  style={{ minHeight: 0 }}
                >
                  ✎
                </button>
              )}
            </p>
          )}
          {(!placesRepeat || editingPlaces) && (
            <h3 className="m-0 flex flex-wrap items-center text-lg font-semibold">
              <span className="[&_button]:w-auto [&_input]:w-32">
                <TextCell
                  value={leg.from_place}
                  placeholder="起點"
                  onCommit={required((from_place) => patch({ from_place }))}
                />
              </span>
              <span aria-hidden="true">→</span>
              <span className="[&_button]:w-auto [&_input]:w-32">
                <TextCell
                  value={leg.to_place}
                  placeholder="終點"
                  onCommit={required((to_place) => patch({ to_place }))}
                />
              </span>
            </h3>
          )}
          <EntryTimes entry={leg} day={day} onSave={patchAsync} />
          <Problem>{promoteProblem}</Problem>
        </div>
        <TypeSelect
          value={type}
          onChange={(transport_type) => patch({ transport_type })}
          className="shrink-0 py-1"
        />
        <EntryMenu
          leg={leg}
          leading={menuActions}
          roundTrip={roundTrip}
          deleteLabel={isBackup ? '刪除備案' : '刪除這段'}
          onPatch={patch}
          onPromote={isBackup ? promote : null}
          onDelete={() => setConfirming(true)}
        />
      </div>

      {fields.length > 0 && (
        <dl className="m-0 mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          {fields.map((field) => (
            <Field key={field} label={fieldLabel(type, field)}>
              <LegFieldCell leg={leg} field={field} ticketTypes={ticketTypes} patch={patch} />
            </Field>
          ))}
        </dl>
      )}

      {shows(leg, 'booking_code') && (
        <div className="mt-2">
          <BookingCode
            code={leg.booking_code}
            label={flagLabel(type, 'booking_code')}
            onCommit={(booking_code) => patch({ booking_code })}
          />
        </div>
      )}

      {ticks.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {ticks.map((tick) => (
            <button
              key={tick}
              type="button"
              aria-pressed={leg[tick]}
              onClick={() => patch({ [tick]: !leg[tick] })}
              className={`rounded-md px-3 text-sm ${
                leg[tick] ? 'bg-brand text-on-brand' : 'bg-surface-2 text-danger'
              }`}
              style={{ minHeight: 32 }}
            >
              {leg[tick] ? '✓ ' : ''}
              {tickLabel(type, tick, leg[tick])}
            </button>
          ))}
        </div>
      )}

      <dl className="m-0 mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <Field label="備註">
          <TextAreaCell value={leg.notes} placeholder="—" ariaLabel="備註" onCommit={(notes) => patch({ notes })} />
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
              <LegCard
                key={backup.id}
                leg={backup}
                backupNumber={number}
                entry={leg}
                day={day}
                ticketTypes={ticketTypes}
                actions={actions}
              />
            )}
            <AddLeg
              label="+ 新增備案"
              startFrom={leg}
              starting={startingTimes(leg, { onDay: Boolean(day) })}
              day={day}
              ticketTypes={ticketTypes}
              onAdd={(payload) => actions.addBackup.mutateAsync({ legId: leg.id, payload })}
            />
          </Backups>
        </>
      )}

      {confirming && (
        <ConfirmDialog
          title={`刪除「${leg.from_place} → ${leg.to_place}」？`}
          body={
            isBackup
              ? '這個備案的訂票資料會一起刪除，原本的這一段不受影響。'
              : '這一段的訂票資料和它的備案會一起刪除，連結的打包清單不受影響。'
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

/** One field of the type in the add form: an input (車票類型 suggesting), or a ride type. */
function AddField({ type, field, value, ticketTypes, onChange }) {
  const label = fieldLabel(type, field)
  if (field === 'ride_type') {
    return (
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      >
        {rideTypeOptions(type).map((option) => (
          <option key={option} value={option}>
            {option === '' ? label : RIDE_TYPE_LABELS[option]}
          </option>
        ))}
      </select>
    )
  }
  if (field === 'ticket_type') {
    return (
      <Combobox
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={onChange}
        options={ticketTypes}
        className={`${inputClass} w-28`}
      />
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
 * + 新增一段 or + 新增備案 (`label`): 類型 first, then only that type's fields,
 * and a 顯示 checkbox for each optional tick and code, starting at the type's
 * default. Times are optional. The booking code, 備註 and 連結 are filled in
 * on the card. `startFrom`, on + 新增備案, is the entry whose places the form
 * opens with, and `starting` the times it does, as they are at that moment. `day` is the day it goes on, on a
 * 多日 trip. With `onClose` the form is open from the start, and its owner takes
 * it away.
 */
export function AddLeg({
  label = '+ 新增一段',
  startFrom = null,
  starting = NO_TIMES,
  day = null,
  ticketTypes,
  onAdd,
  onClose = null,
}) {
  const [open, setOpen] = useState(Boolean(onClose))
  const [type, setType] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [departs, setDeparts] = useState(starting.departs)
  const [arrives, setArrives] = useState(starting.arrives)
  const [values, setValues] = useState({})
  const [flags, setFlags] = useState({})
  const [problem, setProblem] = useState(null)
  const ready = type && from.trim() && to.trim()

  const reset = () => {
    setType('')
    setFrom('')
    setTo('')
    setValues({})
    setFlags({})
    setProblem(null)
    if (onClose) onClose()
    else setOpen(false)
  }

  const start = () => {
    if (startFrom) {
      setFrom(startFrom.from_place)
      setTo(startFrom.to_place)
    }
    setDeparts(starting.departs)
    setArrives(starting.arrives)
    setOpen(true)
  }

  const pickType = (next) => {
    setType(next)
    setFlags(defaultFlags(next))
  }

  const submit = async () => {
    if (!ready) return
    const unfinished = timesProblem(departs, arrives)
    if (unfinished) {
      setProblem(unfinished)
      return
    }
    const payload = {
      transport_type: type,
      from_place: from.trim(),
      to_place: to.trim(),
      departs_at: timePayload(departs),
      arrives_at: timePayload(arrives),
    }
    for (const field of fieldsFor(type)) {
      const text = (values[field] ?? '').trim()
      if (field === 'price') {
        const price = parseWholeNumber(text)
        if (price === undefined) {
          setProblem('價錢要是整數')
          return
        }
        payload.price = price
      } else {
        payload[field] = text || null
      }
    }
    for (const flag of toggleableFlags(type)) payload[flagField(flag)] = Boolean(flags[flagField(flag)])
    try {
      await onAdd(payload)
      reset()
    } catch (caught) {
      setProblem(hasStatus(caught, 422) ? timesRefused('transport') : '發生錯誤')
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={start} className={`${smallButton} self-start`}>
        {label}
      </button>
    )
  }
  const optional = type ? toggleableFlags(type) : []
  return (
    <div className="w-full rounded-md border border-dashed border-border-strong p-3">
      <TypeSelect value={type} onChange={pickType} placeholder="選擇類型" autoFocus />
      {type && (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              aria-label="起點"
              placeholder="起點"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className={`${inputClass} w-32`}
            />
            <span className="text-text-faint">→</span>
            <input
              aria-label="終點"
              placeholder="終點"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className={`${inputClass} w-32`}
            />
          </div>
          <div className="mt-2">
            <TimesInputs
              day={day}
              departs={departs}
              arrives={arrives}
              onDeparts={setDeparts}
              onArrives={setArrives}
            />
          </div>
          {fieldsFor(type).length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {fieldsFor(type).map((field) => (
                <AddField
                  key={field}
                  type={type}
                  field={field}
                  value={values[field] ?? ''}
                  ticketTypes={ticketTypes}
                  onChange={(value) => setValues({ ...values, [field]: value })}
                />
              ))}
            </div>
          )}
          {optional.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-muted">
              <span>顯示</span>
              {optional.map((flag) => (
                <label key={flag} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={Boolean(flags[flagField(flag)])}
                    onChange={(event) => setFlags({ ...flags, [flagField(flag)]: event.target.checked })}
                  />
                  {flagLabel(type, flag)}
                </label>
              ))}
            </div>
          )}
        </>
      )}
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
