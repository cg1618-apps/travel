/**
 * One day of a 多日 trip: its heading, title and remark, its entries in order,
 * and + 交通 / + 景點 / + 用餐 / + 住宿 at the end. A new entry's start opens at the
 * end of what comes before it (`nextStart`).
 *
 * An entry is dragged within its day by its ⠿; its ⋯ adds another below it or
 * moves it to another day, and attaches a meal to another entry. Timed entries keep time order, so a drop that would
 * break it is put back and says why.
 */

import { useState } from 'react'

import {
  attachTargets,
  dayHeading,
  dayName,
  entriesOf,
  keepsTimeOrder,
  laterNights,
  moved,
  nextStart,
} from '../../lib/days'
import { entryName } from '../../lib/entryTypes'
import { ENTRY_TYPES, ENTRY_TYPE_LABELS } from '../../lib/labels'
import { NO_TIMES, timeValue } from '../../lib/times'
import { TextAreaCell, TextCell } from '../Cell'
import { ConfirmDialog } from '../ConfirmDialog'
import { RowMenu } from '../RowMenu'
import { DragHandle, SortableItem, SortableList } from '../Sortable'
import { EmptyState } from '../States'
import { AddLeg, LegCard } from './LegCard'
import { Problem } from './parts'
import { AddPlace, PlaceCard } from './PlaceCard'
import { inputClass, partId, sectionClass, smallButton } from './shared'

function AddEntry({ entryType, ...props }) {
  return entryType === 'transport' ? (
    <AddLeg {...props} />
  ) : (
    <AddPlace entryType={entryType} {...props} />
  )
}

/** 在下面新增: which kind first, then its form. */
function InsertBelow({ day, starting, ticketTypes, onAdd, onClose }) {
  const [entryType, setEntryType] = useState(null)
  if (entryType) {
    return (
      <AddEntry
        entryType={entryType}
        day={day}
        starting={starting}
        ticketTypes={ticketTypes}
        onAdd={onAdd}
        onClose={onClose}
      />
    )
  }
  return (
    <div className="flex flex-wrap gap-2">
      {ENTRY_TYPES.map((type) => (
        <button key={type} type="button" onClick={() => setEntryType(type)} className={smallButton}>
          + {ENTRY_TYPE_LABELS[type]}
        </button>
      ))}
      <button type="button" onClick={onClose} className={smallButton}>
        取消
      </button>
    </div>
  )
}

/** A select an entry's ⋯ opens: where to move or attach it. `options` are
 * `{ id, label }`. */
function PickPlace({ label, prompt, options, onPick, onClose }) {
  const [problem, setProblem] = useState(null)
  const pick = async (id) => {
    try {
      await onPick(Number(id))
    } catch {
      setProblem('發生錯誤')
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        autoFocus
        aria-label={label}
        value=""
        onChange={(event) => pick(event.target.value)}
        className={inputClass}
      >
        <option value="" disabled>
          {prompt}
        </option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
      <button type="button" onClick={onClose} className={smallButton}>
        取消
      </button>
      <Problem>{problem}</Problem>
    </div>
  )
}

/** One entry, and what its ⋯ opened beneath it. */
function DayEntry({ leg, day, days, targets, startingAfter, ticketTypes, actions, onAdd }) {
  const [opened, setOpened] = useState(null)
  const close = () => setOpened(null)
  const menuActions = [{ label: '在下面新增', onSelect: () => setOpened('insert') }]
  if (days.length > 1) menuActions.push({ label: '移到別天', onSelect: () => setOpened('move') })
  if (leg.entry_type === 'meal' && targets.length > 0) {
    menuActions.push({ label: '附加到其他項目', onSelect: () => setOpened('attach') })
  }
  const patch = (changes) => actions.patchLeg.mutateAsync({ id: leg.id, changes })
  const Card = leg.entry_type === 'transport' ? LegCard : PlaceCard
  return (
    <SortableItem id={leg.id} as="li" className="flex flex-col gap-3 rounded-md">
      <Card
        leg={leg}
        day={day}
        handle={<DragHandle label={entryName(leg)} className="pt-1.5" />}
        menuActions={menuActions}
        ticketTypes={ticketTypes}
        actions={actions}
      />
      {opened === 'insert' && (
        <InsertBelow
          day={day}
          starting={startingAfter(leg)}
          ticketTypes={ticketTypes}
          onAdd={(payload) => onAdd({ ...payload, after_id: leg.id })}
          onClose={close}
        />
      )}
      {opened === 'move' && (
        <PickPlace
          label={`把「${entryName(leg)}」移到`}
          prompt="移到哪一天"
          options={days
            .filter((other) => other.id !== leg.day_id)
            .map((other) => ({ id: other.id, label: dayHeading(other) }))}
          onPick={(day_id) => patch({ day_id })}
          onClose={close}
        />
      )}
      {opened === 'attach' && (
        <PickPlace
          label={`把「${entryName(leg)}」附加到`}
          prompt="附加到哪個項目"
          options={targets.map((target) => ({ id: target.id, label: entryName(target) }))}
          onPick={(attached_to_id) => patch({ attached_to_id })}
          onClose={close}
        />
      )}
    </SortableItem>
  )
}

/** The day's ⋯: 上移, 下移, 在後面新增一天, 刪除這天. */
function DayMenu({ day, days, onReorder, onInsert, onDelete }) {
  const [open, setOpen] = useState(false)
  const index = days.indexOf(day)
  const ids = days.map((row) => row.id)
  const actions = []
  if (index > 0) actions.push({ label: '上移', onSelect: () => onReorder(moved(ids, index, index - 1)) })
  if (index < days.length - 1) {
    actions.push({ label: '下移', onSelect: () => onReorder(moved(ids, index, index + 1)) })
  }
  actions.push({ label: '在後面新增一天', onSelect: onInsert })
  if (days.length > 1) actions.push({ label: '刪除這天', danger: true, onSelect: onDelete })
  return (
    <>
      <button
        type="button"
        aria-label={`${dayName(day)} 的選單`}
        aria-haspopup="menu"
        onClick={() => setOpen(true)}
        className="px-2 text-text-faint hover:text-text"
        style={{ minHeight: 0 }}
      >
        ⋯
      </button>
      <RowMenu open={open} onClose={() => setOpen(false)} actions={actions} />
    </>
  )
}

export function DaySection({ day, trip, ticketTypes, actions }) {
  const [problem, setProblem] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const entries = entriesOf(trip, day)
  const nights = laterNights(trip, day)
  const targets = attachTargets(trip, day)
  const startingAfter = (leg) => {
    const start = nextStart(trip, day, leg)
    if (!start) return NO_TIMES
    const { at, offset } = start
    return { ...NO_TIMES, departs: timeValue(at, offset), departsOffset: offset, arrivesOffset: offset }
  }
  const patchDay = (changes) => actions.patchDay.mutate({ id: day.id, changes })
  const addEntry = (payload) =>
    actions.addLeg.mutateAsync({ tripId: trip.id, payload: { ...payload, day_id: day.id } })
  const attempt = async (promise) => {
    try {
      await promise
      setProblem(null)
    } catch {
      setProblem('發生錯誤')
    }
  }

  const reorder = (from, to) => {
    const next = moved(entries, from, to)
    if (!keepsTimeOrder(next)) {
      setProblem('有時間的項目要依時間先後排列。')
      return
    }
    attempt(actions.orderDay.mutateAsync({ id: day.id, ids: next.map((leg) => leg.id) }))
  }

  return (
    <section id={partId(day.id)} className={sectionClass} aria-label={dayName(day)}>
      <div className="flex items-center gap-2 border-b border-border pb-1">
        <h2 className="m-0 shrink-0 text-sm font-semibold tabular-nums text-text-muted">
          {dayHeading(day)}
        </h2>
        <div className="min-w-0 flex-1 font-semibold">
          <TextCell
            value={day.title}
            placeholder="這天的標題"
            onCommit={(title) => patchDay({ title })}
          />
        </div>
        <DayMenu
          day={day}
          days={trip.days}
          onReorder={(ids) => attempt(actions.orderDays.mutateAsync({ tripId: trip.id, ids }))}
          onInsert={() =>
            attempt(actions.addDay.mutateAsync({ tripId: trip.id, payload: { after_id: day.id } }))
          }
          onDelete={() => setConfirming(true)}
        />
      </div>
      <TextAreaCell
        value={day.notes}
        placeholder="這天的備註"
        ariaLabel={`${dayName(day)} 備註`}
        onCommit={(notes) => patchDay({ notes })}
      />
      <Problem>{problem}</Problem>

      <div className="mt-2 flex flex-col gap-3">
        {entries.length === 0 && nights.length === 0 && <EmptyState>這天還沒有任何安排。</EmptyState>}
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          <SortableList ids={entries.map((leg) => leg.id)} onMove={reorder}>
            {entries.map((leg) => (
              <DayEntry
                key={leg.id}
                leg={leg}
                day={day}
                days={trip.days}
                targets={targets}
                startingAfter={startingAfter}
                ticketTypes={ticketTypes}
                actions={actions}
                onAdd={addEntry}
              />
            ))}
          </SortableList>
        </ul>
        {nights.map(({ leg, night }) => (
          <p key={leg.id} className="m-0 px-3 text-sm text-text-muted">
            住宿：{leg.place}（第 {night} 晚）
          </p>
        ))}
        <div className="flex flex-wrap gap-2">
          {ENTRY_TYPES.map((entryType) => (
            <AddEntry
              key={entryType}
              entryType={entryType}
              label={`+ ${ENTRY_TYPE_LABELS[entryType]}`}
              day={day}
              starting={startingAfter(null)}
              ticketTypes={ticketTypes}
              onAdd={addEntry}
            />
          ))}
        </div>
      </div>

      {confirming && (
        <ConfirmDialog
          title={`刪除 ${dayName(day)}？`}
          body={
            entries.length > 0
              ? `這天的 ${entries.length} 個項目、它們的備案和附加的用餐會一起刪除，後面的日子會往前移一天。`
              : '後面的日子會往前移一天。'
          }
          confirmLabel="刪除"
          onConfirm={() => {
            setConfirming(false)
            attempt(actions.deleteDay.mutateAsync(day.id))
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </section>
  )
}
