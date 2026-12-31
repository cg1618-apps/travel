/**
 * One row of the sheet, and the cell a tap changes without opening an editor:
 * 打包狀態 and Double Check.
 *
 * Split out of `Grid.jsx` so the sheet file holds the table's shape — columns,
 * groups, filters, adding — and this one holds what a single row does. The
 * row is a sortable item: its grip, beside the number, drags it within its
 * 類別. Value columns are tinted by `lib/tones.js`.
 *
 * The row number is pinned to the left edge while the sheet scrolls sideways,
 * so it is painted on the canvas: whatever slides under it must not show. Its
 * right edge is a shadow, because a collapsed border scrolls away with the
 * table rather than staying with the cell.
 */

import { useCallback, useState } from 'react'

import { useLongPress } from '../hooks/useLongPress'
import { TIMINGS } from '../lib/timing'
import {
  CHECK_FIELDS,
  CHECK_LABELS,
  NEED_LABELS,
  NEEDS,
  STATUS_LABELS,
  TIMING_LABELS,
  checkState,
} from '../lib/labels'
import { itemTitle, rowActions } from '../lib/rowMenu'
import { tapCheck, tapStatus } from '../lib/status'
import { CHECK_TONES, NEED_TONES, STATUS_TONES, TIMING_TONES, toneClass, toneForText } from '../lib/tones'
import { PackedCountCell, QuantityCell, SelectCell, TextAreaCell, TextCell } from './Cell'
import { RowMenu } from './RowMenu'
import { DragHandle, SortableItem } from './Sortable'

const NEED_OPTIONS = ['', ...NEEDS]
const NEED_OPTION_LABELS = { '': '—', ...NEED_LABELS }

/**
 * Three stored, two tapped: a tap toggles the two that are progress, and the
 * third - 不需打包, 不需確認 - is a long-press or the ⋯ menu away.
 */
function TapCell({ label, title, struck = false, onTap, onMenu }) {
  const press = useLongPress(onMenu)
  return (
    <button
      type="button"
      {...press.handlers}
      onClick={(event) => {
        if (press.consumeClick(event)) return
        onTap()
      }}
      aria-label={`${title}：${label}，點一下切換`}
      title="點一下切換，長按開啟選單"
      className={`w-full bg-transparent px-2 py-1.5 text-left text-sm select-none ${
        struck ? 'line-through' : ''
      }`}
      style={{ minHeight: 0, WebkitTouchCallout: 'none' }}
    >
      {label}
    </button>
  )
}

const cell = 'border-r border-border'

export const NUMBER_CELL =
  'sticky left-0 z-[1] min-w-10 bg-canvas px-1 text-center text-xs text-text-faint tabular-nums shadow-[inset_-1px_0_0_var(--c-border)]'

export function GridRow({
  item,
  number,
  showCategory,
  showName,
  continuesRun,
  sortLabel,
  categories,
  locations,
  onPatch,
  onDelete,
  onAddVariant,
  selecting = false,
  selected = false,
  onToggleSelected,
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const openMenu = useCallback(() => setMenuOpen(true), [])
  const closeMenu = useCallback(() => setMenuOpen(false), [])
  const patch = (changes) => onPatch(item.id, changes)

  return (
    <SortableItem
      id={item.id}
      as="tr"
      className={`border-t ${continuesRun ? 'border-border/40' : 'border-border'} ${
        item.status === 'no_need' ? 'text-text-faint' : ''
      }`}
    >
      <td className={NUMBER_CELL}>{number}</td>
      <td className="text-center">
        {selecting ? (
          <input
            type="checkbox"
            className="size-4 align-middle"
            aria-label={`選取「${itemTitle(item)}」`}
            checked={selected}
            onChange={() => onToggleSelected(item.id)}
          />
        ) : (
          <DragHandle label={sortLabel} />
        )}
      </td>
      <td className={cell}>
        <TextCell
          value={item.category}
          blank={!showCategory}
          placeholder="—"
          options={categories}
          onCommit={(category) => patch({ category })}
        />
      </td>
      <td className="border-r border-border/40">
        <TextCell
          value={item.name}
          blank={!showName}
          placeholder="（未命名）"
          onCommit={(name) => name && patch({ name })}
        />
      </td>
      <td className={cell}>
        <TextCell value={item.detail} placeholder="" onCommit={(detail) => patch({ detail })} />
      </td>
      <td className={cell}>
        <QuantityCell item={item} onCommit={patch} />
      </td>
      <td className={cell}>
        <PackedCountCell
          item={item}
          onCommit={(quantity_packed) => patch({ quantity_packed })}
        />
      </td>
      <td className={`${cell} ${toneClass(STATUS_TONES[item.status])}`}>
        <TapCell
          label={STATUS_LABELS[item.status]}
          title={itemTitle(item)}
          struck={item.status === 'no_need'}
          onTap={() => patch({ status: tapStatus(item.status) })}
          onMenu={openMenu}
        />
      </td>
      <td className={`${cell} ${toneClass(CHECK_TONES[checkState(item)])}`}>
        <TapCell
          label={CHECK_LABELS[checkState(item)]}
          title={`${itemTitle(item)}：Double Check`}
          onTap={() => patch(CHECK_FIELDS[tapCheck(checkState(item))])}
          onMenu={openMenu}
        />
      </td>
      <td className={`${cell} ${toneClass(TIMING_TONES[item.timing])}`}>
        <SelectCell
          value={item.timing}
          options={TIMINGS}
          labels={TIMING_LABELS}
          ariaLabel={`${itemTitle(item)}：打包時機`}
          onCommit={(timing) => patch({ timing })}
        />
      </td>
      <td className={`${cell} ${toneClass(NEED_TONES[item.need])}`}>
        <SelectCell
          value={item.need}
          options={NEED_OPTIONS}
          labels={NEED_OPTION_LABELS}
          ariaLabel={`${itemTitle(item)}：需求`}
          onCommit={(need) => patch({ need })}
        />
      </td>
      <td className={`${cell} ${toneClass(toneForText(item.location))}`}>
        <TextCell
          value={item.location}
          placeholder="—"
          options={locations}
          onCommit={(location) => patch({ location })}
        />
      </td>
      <td className={cell}>
        <TextAreaCell
          value={item.notes}
          placeholder="—"
          ariaLabel={`${itemTitle(item)}：備註`}
          onCommit={(notes) => patch({ notes })}
        />
      </td>
      <td className="text-center">
        <button
          type="button"
          onClick={openMenu}
          aria-label={`${itemTitle(item)} 的選單`}
          aria-haspopup="menu"
          className="px-2 py-1.5 text-text-faint hover:text-text"
          style={{ minHeight: 0 }}
        >
          ⋯
        </button>
        <RowMenu
          open={menuOpen}
          onClose={closeMenu}
          actions={rowActions(item, { onPatch, onAddVariant, onDelete })}
        />
      </td>
    </SortableItem>
  )
}
