/**
 * 行程: one trip, in full, entry by entry (一段 on screen, a leg in the API).
 *
 * The sheet's tab, as cards — one per entry, with the booking code large
 * enough to read off a phone at a ticket gate. `/trips/:tripId` only - the
 * index is `Trips.jsx`. A trip carries 狀態, 保存, 當作範本, 已準備完成, its
 * ticket status and 單程 / 來回 / 多日 in its header; ← 行程 returns to the tab it is
 * on, and the whole header sticks to the top while the entries scroll under
 * it. Every field is a cell that commits on Enter or blur; the times, the
 * packing list link and the ticks are the exceptions, because each has a
 * refusal worth showing.
 *
 * What a card shows follows its 類型 (`lib/legTypes.js`): the type's fields,
 * and the ticks and booking code it has - fixed ones always, optional ones
 * when switched on in the card's ⋯ menu.
 *
 * A round trip (來回) keeps the trip's overall 備註 in the header and shows two
 * sections, 去程 and 回程, each with its own title, remark and + 新增一段; an
 * entry moves between them from its ⋯ menu.
 *
 * A 多日 trip shows its days instead (`DaySection`), each a mix of 交通, 景點,
 * 用餐 and 住宿 in one order, under a header that also carries Day 1's date.
 *
 * Both have a 目錄 to jump between their parts (`trip/Contents`).
 *
 * Under each entry are its 備案: backups, each a card like the entry's own, in
 * a list of their own with + 新增備案. They count for nothing the trip reads -
 * see `Trip.legs` on the server - until 設為主要 swaps one with the entry.
 *
 * A 範本's header carries + 從這份範本建立行程, so starting a trip from it
 * needs no trip back to the index.
 */

import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'

import { endpoints } from '../api/endpoints'
import { TextAreaCell, TextCell } from '../components/Cell'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { CreateFromTemplate } from '../components/CreateFromTemplate'
import { EvictDialog } from '../components/EvictDialog'
import { SaveControls, UsageSelect } from '../components/KindControls'
import { LinksField } from '../components/LinkRows'
import { RowMenu } from '../components/RowMenu'
import { Segmented } from '../components/Segmented'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { ContentsBar, ContentsRow } from '../components/trip/Contents'
import { DaySection } from '../components/trip/DaySection'
import { AddLeg, LegCard } from '../components/trip/LegCard'
import { Problem } from '../components/trip/parts'
import { hasStatus, inputClass, partId, sectionClass, smallButton } from '../components/trip/shared'
import { useHeightVariable } from '../hooks/useHeightVariable'
import { send, useApiMutation, useApiQuery } from '../hooks/useApiQuery'
import { required } from '../lib/cells'
import { daysApart, tripParts } from '../lib/days'
import { keysFor } from '../lib/keys'
import { AUTO_SAVE_LIMIT, badgeFor, isAutoSaved, tabFor } from '../lib/kinds'
import {
  DONE_LABEL,
  LEG_LABELS,
  SHAPES,
  SHAPE_LABELS,
  TICKET_STATUSES,
  TICKET_STATUS_LABELS,
} from '../lib/labels'
import {
  copyStart,
  needsStartDate,
  readinessHint,
  sortLegs,
  tripReadiness,
  tripSpan,
  unlinkedNotice,
} from '../lib/trips'

const TRIPS = ['trips']
const INVALIDATE = [TRIPS, ['packing-list'], ['packing-lists'], ['label-options']]
const SECTIONS = ['outbound', 'return']
// Where each section keeps its title and remark. The trip's own `notes` is the
// overall 備註, one-way or round trip.
const SECTION_FIELDS = {
  outbound: { title: 'outbound_title', remark: 'outbound_notes' },
  return: { title: 'return_title', remark: 'return_notes' },
}

// An id that is not a number - /trips/current, a stale /trips/<word> - is a
// 422 from the API rather than a 404, and means the same: no such trip.
const notFound = (error) => hasStatus(error, 404) || hasStatus(error, 422)

function useTripMutation(mutationFn, onError) {
  return useApiMutation({ invalidate: INVALIDATE, mutationFn, onError })
}

/**
 * The trip header's ⋯: 保存 (or 取消保存), 當作範本, 刪除行程. A 範本's kind
 * never changes, so it offers only 刪除行程.
 */
function TripMenu({ trip, onToggleSaved, onMakeTemplate, onDelete }) {
  const [open, setOpen] = useState(false)
  const remove = { label: '刪除行程', danger: true, onSelect: onDelete }
  const actions =
    trip.kind === 'template'
      ? [remove]
      : [
          { label: trip.kind === 'saved' ? '取消保存' : '保存', onSelect: onToggleSaved },
          { label: '當作範本', onSelect: onMakeTemplate },
          remove,
        ]
  return (
    <>
      <button
        type="button"
        aria-label={`${trip.name} 的選單`}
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

/** After a copy: which template legs had a packing list the copy did not carry. */
function UnlinkedNotice({ entries, onDismiss }) {
  if (!entries?.length) return null
  return (
    <div
      role="status"
      className="mt-3 rounded-md border border-border-strong bg-surface-2 p-3 text-sm"
    >
      {entries.map((entry) => (
        <p key={`${entry.from_place}-${entry.to_place}-${entry.packing_list_name}`} className="m-0">
          {unlinkedNotice(entry)}
        </p>
      ))}
      <button type="button" onClick={onDismiss} className={`${smallButton} mt-2`}>
        知道了
      </button>
    </div>
  )
}

const badge = 'shrink-0 rounded-sm bg-surface-2 px-2 text-xs font-normal text-text-muted'

/**
 * 已準備完成 and the ticket status, side by side. The checkbox cannot be
 * ticked until the trip is ready - the hint says what is missing - but can
 * always be unticked. The server decides the same, so a 422 is still shown.
 */
function Readiness({ trip, onPatch }) {
  const [problem, setProblem] = useState(null)
  const readiness = tripReadiness(trip)
  const hint = readinessHint(readiness)
  const blocked = !trip.done && !readiness.ready

  const setDone = async (done) => {
    try {
      await onPatch({ done })
      setProblem(null)
    } catch (caught) {
      setProblem(hasStatus(caught, 422) ? `還沒準備完成：${hint ?? caught.message}` : '發生錯誤')
    }
  }

  return (
    <>
      <label className={`flex items-center gap-1 text-sm ${blocked ? 'text-text-faint' : 'text-text-muted'}`}>
        <input
          type="checkbox"
          checked={Boolean(trip.done)}
          disabled={blocked}
          onChange={(event) => setDone(event.target.checked)}
          aria-label={`「${trip.name}」${DONE_LABEL}`}
          aria-describedby={blocked ? 'readiness-hint' : undefined}
          className="size-4"
        />
        {DONE_LABEL}
        {blocked && (
          <span id="readiness-hint" className="text-xs text-danger">
            （{hint}）
          </span>
        )}
      </label>
      <Segmented
        value={trip.ticket_status}
        options={TICKET_STATUSES}
        labels={TICKET_STATUS_LABELS}
        missing="not_bought"
        ariaLabel="買票狀態"
        onChange={(ticket_status) => onPatch({ ticket_status }).catch(() => setProblem('發生錯誤'))}
      />
      {problem && (
        <p role="alert" className="m-0 w-full text-xs text-danger">
          {problem}
        </p>
      )}
    </>
  )
}

/** What each change of shape does: where things go, and what it deletes. */
function shapeChange(from, to) {
  if (to === 'multi_day') {
    return {
      body:
        from === 'round_trip'
          ? '去程會變成 Day 1，回程會放到它實際的那一天（沒有日期就是 Day 2），標題和備註會一起帶過去。'
          : '每一段會依日期放到各天，沒有日期的放在 Day 1。',
    }
  }
  if (from === 'multi_day') {
    return to === 'round_trip'
      ? {
          body: 'Day 1 的交通會變成去程，之後每一天的交通會變成回程，標題和備註會一起帶過去。',
          warning: '景點、用餐和住宿，以及它們的備案，都會刪除，無法復原。附加在交通的用餐會留著。',
        }
      : {
          body: '所有交通會放在同一個列表。',
          warning:
            '景點、用餐和住宿，以及它們的備案，還有每一天的標題和備註，都會刪除，無法復原。附加在交通的用餐會留著。',
        }
  }
  return to === 'one_way'
    ? {
        body: '去程和回程的每一段會放在同一個列表。',
        warning: '去程和回程的標題和備註會刪除，無法復原。',
      }
    : { body: '目前的每一段會放在去程。' }
}

/**
 * 單程 / 來回 / 多日. Every change is confirmed first, in red when the new shape
 * has no room for something - whether or not this trip has any. 多日 needs a
 * first day, so a trip with no times anywhere is asked for one there.
 */
function ShapeToggle({ trip, onPatch }) {
  const [target, setTarget] = useState(null)
  const [problem, setProblem] = useState(null)
  const [date, setDate] = useState('')
  const asksDate = target === 'multi_day' && tripSpan(trip) === null
  const { body, warning } = target ? shapeChange(trip.shape, target) : {}

  const change = async () => {
    const shape = target
    setTarget(null)
    try {
      await onPatch({ shape, shape_confirmed: true, ...(asksDate ? { start_date: date } : {}) })
      setProblem(null)
    } catch (caught) {
      setProblem(hasStatus(caught, 422) ? '無法改成多日：整趟不能超過 60 天。' : '發生錯誤')
    }
  }
  return (
    <>
      <Segmented
        value={trip.shape}
        options={SHAPES}
        labels={SHAPE_LABELS}
        ariaLabel="行程型態"
        onChange={setTarget}
      />
      {target && (
        <ConfirmDialog
          title={`從${SHAPE_LABELS[trip.shape]}改成${SHAPE_LABELS[target]}？`}
          body={body}
          warning={warning}
          confirmLabel={`改成${SHAPE_LABELS[target]}`}
          blocked={asksDate && !date}
          onConfirm={change}
          onCancel={() => setTarget(null)}
        >
          {asksDate && (
            <label className="mt-3 flex items-center gap-2 text-sm text-text-muted">
              第一天的日期
              <input
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className={inputClass}
              />
            </label>
          )}
        </ConfirmDialog>
      )}
      {problem && (
        <p role="alert" className="m-0 w-full text-xs text-danger">
          {problem}
        </p>
      )}
    </>
  )
}

/**
 * Day 1's date. Moving it moves every entry's times, so it is confirmed, and
 * asked on Enter or blur rather than on each part of the date typed.
 */
function StartDate({ trip, onPatch }) {
  const [date, setDate] = useState(trip.start_date)
  const [confirming, setConfirming] = useState(false)
  const [problem, setProblem] = useState(null)
  const undo = () => {
    setConfirming(false)
    setDate(trip.start_date)
  }
  const ask = () => {
    if (!date) undo()
    else if (date !== trip.start_date) setConfirming(true)
  }
  const move = async () => {
    setConfirming(false)
    try {
      await onPatch({ start_date: date })
      setProblem(null)
    } catch {
      setDate(trip.start_date)
      setProblem('發生錯誤')
    }
  }
  const days = date ? daysApart(trip.start_date, date) : 0
  return (
    <>
      <label className="flex items-center gap-1 text-sm text-text-muted">
        出發日期
        <input
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
          onBlur={ask}
          onKeyDown={keysFor(ask, undo)}
          className={inputClass}
        />
        <Problem>{problem}</Problem>
      </label>
      {confirming && (
        <ConfirmDialog
          title={`出發日期改成 ${date}？`}
          body={`每一天和所有項目的時間都會一起${days > 0 ? '延後' : '提前'} ${Math.abs(days)} 天。`}
          confirmLabel="一起移動"
          onConfirm={move}
          onCancel={undo}
        />
      )}
    </>
  )
}

/** A 多日 trip's days, then + 新增一天. */
function Days({ trip, ticketTypes, actions }) {
  const [problem, setProblem] = useState(null)
  const addDay = async () => {
    try {
      await actions.addDay.mutateAsync({ tripId: trip.id, payload: {} })
      setProblem(null)
    } catch (caught) {
      setProblem(hasStatus(caught, 422) ? '一個行程最多 60 天。' : '發生錯誤')
    }
  }
  return (
    <>
      {trip.days.map((day) => (
        <DaySection key={day.id} day={day} trip={trip} ticketTypes={ticketTypes} actions={actions} />
      ))}
      <button type="button" onClick={addDay} className={`${smallButton} mt-6`}>
        + 新增一天
      </button>
      <Problem>{problem}</Problem>
    </>
  )
}

/** The entries of one section (or of a one-way trip), then + 新增一段. */
function LegList({ legs, trip, section, ticketTypes, actions, empty }) {
  return (
    <div className="mt-2 flex flex-col gap-3">
      {legs.length === 0 && <EmptyState>{empty}</EmptyState>}
      {legs.map((leg) => (
        <LegCard
          key={leg.id}
          leg={leg}
          roundTrip={trip.shape === 'round_trip'}
          ticketTypes={ticketTypes}
          actions={actions}
        />
      ))}
      <AddLeg
        ticketTypes={ticketTypes}
        onAdd={(payload) =>
          actions.addLeg.mutateAsync({
            tripId: trip.id,
            payload: section ? { ...payload, section } : payload,
          })
        }
      />
    </div>
  )
}

/** 去程 or 回程 on a round trip: its title, its remark, its entries. */
function Section({ section, trip, legs, ticketTypes, actions, onPatchTrip }) {
  const label = LEG_LABELS[section]
  const { title, remark } = SECTION_FIELDS[section]
  return (
    <section id={partId(section)} className={sectionClass} aria-label={label}>
      <div className="flex items-center gap-2 border-b border-border pb-1">
        <h2 className="m-0 shrink-0 text-sm font-semibold text-text-muted">{label}</h2>
        <div className="min-w-0 flex-1 font-semibold">
          <TextCell
            value={trip[title]}
            placeholder={`${label}標題`}
            onCommit={(value) => onPatchTrip({ [title]: value })}
          />
        </div>
      </div>
      <TextAreaCell
        value={trip[remark]}
        placeholder={`${label}備註`}
        ariaLabel={`${label}備註`}
        onCommit={(value) => onPatchTrip({ [remark]: value })}
      />
      <LegList
        legs={legs}
        trip={trip}
        section={section}
        ticketTypes={ticketTypes}
        actions={actions}
        empty={`${label}還沒有任何一段。`}
      />
    </section>
  )
}

function TripView({ trip, unlinked, ticketTypes, actions, onDeleted, onDismissNotice }) {
  const [confirming, setConfirming] = useState(false)
  const [confirmingUnsave, setConfirmingUnsave] = useState(false)
  const legs = sortLegs(trip.legs)
  const patchTrip = (changes) => actions.patchTrip.mutate({ id: trip.id, changes })
  const patchTripAsync = (changes) => actions.patchTrip.mutateAsync({ id: trip.id, changes })
  const makeTemplate = () => actions.makeTemplate(trip)
  const tab = tabFor(trip)
  const parts = tripParts(trip).map((part) => ({ ...part, id: partId(part.key) }))
  const header = useHeightVariable('--trip-header-h')
  const multiDay = trip.shape === 'multi_day'
  // An entry with no section on a round trip is shown under 去程, which is
  // where the server puts it.
  const sectionOf = (leg) => (leg.section === 'return' ? 'return' : 'outbound')

  return (
    <>
      {/* The header sticks, so the trip's name, 狀態 and 備註 stay in view over
          a long run of legs. -mx-4 px-4 carries the canvas to the column's
          edges past the shell's padding; -mt-3 pt-3 keeps the unscrolled
          layout where it was while leaving a little air once it is stuck. z-10
          lifts it over the leg cards, which set no z-index of their own, and
          stays under the z-50 dialogs and menus. */}
      <div
        ref={header}
        className="sticky top-[var(--nav-h)] z-10 -mx-4 -mt-3 border-b border-border bg-canvas px-4 pt-3 pb-3"
      >
        <Link
          to={tab === 'free' ? '/trips' : `/trips?tab=${tab}`}
          className="text-sm text-text-faint no-underline"
        >
          ← 行程
        </Link>
        <div className="mt-2 flex items-center justify-between gap-2">
          <h1 className="m-0 flex min-w-0 flex-1 items-center gap-2 text-xl font-semibold">
            <span className="min-w-0 flex-1">
              <TextCell
                value={trip.name}
                placeholder="行程名稱"
                onCommit={required((name) => patchTrip({ name }))}
              />
            </span>
            {badgeFor(trip) && <span className={badge}>{badgeFor(trip)}</span>}
          </h1>
          <TripMenu
            trip={trip}
            onToggleSaved={() =>
              trip.kind === 'saved' ? setConfirmingUnsave(true) : patchTrip({ kind: 'saved' })
            }
            onMakeTemplate={makeTemplate}
            onDelete={() => setConfirming(true)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <UsageSelect row={trip} onPatch={patchTrip} />
          <ShapeToggle trip={trip} onPatch={patchTripAsync} />
          {multiDay && <StartDate key={trip.start_date} trip={trip} onPatch={patchTripAsync} />}
          {trip.kind === 'template' && (
            <CreateFromTemplate
              template={trip}
              noun="行程"
              dateRequired={needsStartDate(trip)}
              pending={actions.createFromTemplate.isPending}
              failed={actions.createFromTemplate.isError}
              onCreate={({ name, date }) =>
                actions.createFromTemplate.mutate({
                  name,
                  kind: 'free',
                  copy_from_id: trip.id,
                  ...(date && needsStartDate(trip) ? { start_date: date } : {}),
                })
              }
            />
          )}
          <div className="ml-auto">
            <SaveControls row={trip} noun="行程" onPatch={patchTrip} onMakeTemplate={makeTemplate} />
          </div>
        </div>
        {/* 已準備完成 and the tickets are this trip's own, independent of 狀態
            and kind; a 範本 is only a starting point, so it has neither. */}
        {trip.kind !== 'template' && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Readiness trip={trip} onPatch={patchTripAsync} />
          </div>
        )}
        <TextAreaCell
          value={trip.notes}
          placeholder="備註"
          ariaLabel="備註"
          onCommit={(notes) => patchTrip({ notes })}
        />
        <LinksField links={trip.links} onSave={(links) => patchTripAsync({ links })} />
        {(trip.kind === 'saved' || isAutoSaved(trip) || trip.archive_note) && (
          <TextAreaCell
            value={trip.archive_note}
            placeholder="保存備註"
            ariaLabel="保存備註"
            onCommit={(archive_note) => patchTrip({ archive_note })}
          />
        )}
        {parts.length > 0 && <ContentsRow parts={parts} />}
      </div>
      <UnlinkedNotice entries={unlinked} onDismiss={onDismissNotice} />

      {parts.length > 0 ? (
        <div className="lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-6">
          <ContentsBar parts={parts} />
          <div className="min-w-0">
            {multiDay ? (
              <Days trip={trip} ticketTypes={ticketTypes} actions={actions} />
            ) : (
              SECTIONS.map((section) => (
                <Section
                  key={section}
                  section={section}
                  trip={trip}
                  legs={legs.filter((leg) => sectionOf(leg) === section)}
                  ticketTypes={ticketTypes}
                  actions={actions}
                  onPatchTrip={patchTrip}
                />
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="mt-2">
          <LegList
            legs={legs}
            trip={trip}
            ticketTypes={ticketTypes}
            actions={actions}
            empty="這個行程還沒有任何一段。"
          />
        </div>
      )}

      {confirmingUnsave && (
        <ConfirmDialog
          title={`取消保存「${trip.name}」？`}
          body="取消保存後會回到一般行程（未使用）。"
          confirmLabel="取消保存"
          onConfirm={() => {
            setConfirmingUnsave(false)
            patchTrip({ kind: 'free' })
          }}
          onCancel={() => setConfirmingUnsave(false)}
        />
      )}
      {confirming && (
        <ConfirmDialog
          title={`刪除「${trip.name}」？`}
          body="這個行程和它所有的行程段都會一起刪除，連結的打包清單不受影響。"
          confirmLabel="刪除"
          onConfirm={() => {
            setConfirming(false)
            actions.deleteTrip.mutate(trip.id, { onSuccess: onDeleted })
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}

export default function Trip() {
  const { tripId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  // A refused 過去使用's changes: a decision to put to the person.
  const [refusal, setRefusal] = useState(null)

  const trip = useApiQuery(
    [...TRIPS, 'detail', tripId],
    endpoints.trips.detail(tripId),
    // A 404 or 422 is an answer (no such trip), not a failure worth retrying.
    { retry: (count, error) => !notFound(error) && count < 1 },
  )
  const options = useApiQuery(['label-options'], endpoints.labelOptions.index())
  // Only while a 409 is waiting on a decision: the index names what would go.
  const index = useApiQuery([...TRIPS, 'index'], endpoints.trips.index(), {
    enabled: Boolean(refusal),
  })

  const createTrip = useTripMutation((payload) => send(endpoints.trips.index(), 'POST', payload))
  const patchTrip = useTripMutation(
    ({ id, changes }) => send(endpoints.trips.detail(id), 'PATCH', changes),
    // A 409 is a decision to put to the person, not a failure to report.
    (error, variables) => {
      if (hasStatus(error, 409)) setRefusal(variables.changes)
    },
  )
  const deleteTrip = useTripMutation((id) => send(endpoints.trips.detail(id), 'DELETE'))
  const addLeg = useTripMutation(({ tripId: id, payload }) =>
    send(endpoints.trips.legs(id), 'POST', payload),
  )
  const patchLeg = useTripMutation(({ id, changes }) =>
    send(endpoints.trips.leg(id), 'PATCH', changes),
  )
  const deleteLeg = useTripMutation((id) => send(endpoints.trips.leg(id), 'DELETE'))
  const addBackup = useTripMutation(({ legId, payload }) =>
    send(endpoints.trips.legBackups(legId), 'POST', payload),
  )
  const promoteLeg = useTripMutation((id) => send(endpoints.trips.promoteLeg(id), 'POST'))
  const addDay = useTripMutation(({ tripId: id, payload }) =>
    send(endpoints.trips.days(id), 'POST', payload),
  )
  const orderDays = useTripMutation(({ tripId: id, ids }) =>
    send(endpoints.trips.daysOrder(id), 'PUT', { ids }),
  )
  const patchDay = useTripMutation(({ id, changes }) =>
    send(endpoints.trips.day(id), 'PATCH', changes),
  )
  const deleteDay = useTripMutation((id) => send(endpoints.trips.day(id), 'DELETE'))
  const orderDay = useTripMutation(({ id, ids }) =>
    send(endpoints.trips.dayOrder(id), 'PUT', { ids }),
  )
  // Its own mutation, so a failed 當作範本 is not reported on this form. What
  // the copy could not carry rides along, as it does from the index.
  const createFromTemplate = useApiMutation({
    invalidate: INVALIDATE,
    mutationFn: (payload) => send(endpoints.trips.index(), 'POST', payload),
    onSuccess: (created) =>
      navigate(`/trips/${created.id}`, { state: { unlinked: created.unlinked_from } }),
  })

  const makeTemplate = (source) => {
    // 當作範本 keeps the dates: the copy starts on the source's own first day.
    // A trip with no departure anywhere has nothing to move.
    const first = copyStart(source)
    createTrip.mutate(
      {
        name: source.name,
        kind: 'template',
        copy_from_id: source.id,
        ...(first ? { start_date: first } : {}),
      },
      {
        onSuccess: (created) =>
          navigate(`/trips/${created.id}`, { state: { unlinked: created.unlinked_from } }),
      },
    )
  }

  if (trip.isLoading) return <LoadingState label="載入行程中…" />

  // `overflow-x-clip`, not `-hidden`: both keep a wide leg card (a long
  // booking code, two datetime inputs side by side) from scrolling the page
  // sideways on a phone, but `hidden` also makes <main> a scroll container,
  // and the sticky header would then stick to <main> instead of the viewport.
  // A trip with parts is wider on a wide screen, by the bar beside them.
  const wide = trip.data && trip.data.shape !== 'one_way'
  const shell = (children) => (
    <main
      className={`mx-auto max-w-4xl overflow-x-clip px-4 pb-16 pt-6 ${wide ? 'lg:max-w-6xl' : ''}`}
    >
      {children}
    </main>
  )

  if (trip.isError && !notFound(trip.error)) {
    return <ErrorState error={trip.error} onRetry={trip.refetch} />
  }
  if (trip.isError) {
    return shell(
      <>
        <Link to="/trips" className="text-sm text-text-faint no-underline">
          ← 行程
        </Link>
        <EmptyState>找不到這個行程。</EmptyState>
      </>,
    )
  }

  const ticketTypes = (options.data || [])
    .filter((row) => row.kind === 'ticket_type')
    .map((row) => row.value)
  const actions = {
    patchTrip,
    deleteTrip,
    addLeg,
    patchLeg,
    deleteLeg,
    addBackup,
    promoteLeg,
    addDay,
    orderDays,
    patchDay,
    deleteDay,
    orderDay,
    createFromTemplate,
    makeTemplate,
  }
  const evicting = index.data?.evict_next ?? []

  // 保存 instead moves the doomed trips to 保存, then retries the change. A
  // rejection leaves the dialog closed; the refetch shows the actual state.
  const saveInstead = async () => {
    const changes = refusal
    try {
      await Promise.all(
        evicting.map((row) =>
          patchTrip.mutateAsync({ id: row.id, changes: { kind: 'saved' } }),
        ),
      )
      setRefusal(null)
      patchTrip.mutate({ id: trip.data.id, changes })
    } catch {
      setRefusal(null)
    }
  }

  return shell(
    <>
      <TripView
        key={trip.data.id}
        trip={trip.data}
        unlinked={location.state?.unlinked}
        ticketTypes={ticketTypes}
        actions={actions}
        onDeleted={() => navigate('/trips')}
        // Cleared rather than hidden, so Back and a reload do not bring it back.
        onDismissNotice={() => navigate(location.pathname, { replace: true, state: null })}
      />
      {refusal && index.isSuccess && !index.isFetching && (
        <EvictDialog
          noun="一個行程"
          body={`自動保存最多 ${AUTO_SAVE_LIMIT.trips} 個行程。設為過去使用會刪除最舊的：`}
          evicting={evicting}
          onSaveInstead={saveInstead}
          onConfirm={() => {
            const changes = refusal
            setRefusal(null)
            patchTrip.mutate({ id: trip.data.id, changes: { ...changes, evict_confirmed: true } })
          }}
          onCancel={() => setRefusal(null)}
        />
      )}
    </>,
  )
}
