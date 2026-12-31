import { createPortal } from 'react-dom'

/**
 * A yes/no question put before an action that cannot be taken back.
 *
 * `EvictDialog`'s markup with generic props: a bottom sheet on a phone, a
 * centred card on a wide screen, the action first and cancel beneath it.
 *
 * Drawn on the body: opened from a sticky header it would otherwise sit inside
 * that header's layer, under whatever is above it.
 *
 * `warning` is what would be lost, in red, and turns the action red with it.
 * `children` are what the action still needs, such as a date; `blocked` holds
 * it back until they have it.
 */

export function ConfirmDialog({
  title,
  body,
  warning = null,
  confirmLabel,
  blocked = false,
  onConfirm,
  onCancel,
  children = null,
}) {
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
    >
      <div className="w-full max-w-md rounded-t-2xl border border-border bg-surface p-5 sm:rounded-2xl">
        <h2 id="confirm-title" className="m-0 text-base font-semibold">
          {title}
        </h2>
        <p className="mt-2 text-sm text-text-muted">{body}</p>
        {warning && <p className="mt-2 text-sm font-medium text-danger">{warning}</p>}
        {children}

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            disabled={blocked}
            onClick={onConfirm}
            className={`rounded-md px-4 font-medium disabled:opacity-40 ${
              warning ? 'bg-danger text-white' : 'bg-brand text-on-brand'
            }`}
          >
            {confirmLabel}
          </button>
          <button type="button" onClick={onCancel} className="px-4 text-text-muted">
            取消
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
