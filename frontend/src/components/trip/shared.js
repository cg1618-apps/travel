/** Classes and small checks the trip page's pieces share. */

import { ApiError } from '../../api/client'
import { fromTaipeiInput, taipeiInputValue } from '../../lib/trips'

export const inputClass = 'rounded-md border border-border bg-canvas px-2 py-1.5 text-sm text-text min-w-0'
export const smallButton = 'rounded-md border border-border-strong px-3 text-sm text-text-muted'
export const editButton = 'px-1 text-xs text-text-faint hover:text-text'

export const hasStatus = (error, status) => error instanceof ApiError && error.status === status

/** An instant as a datetime-local input holds it, and back; '' is no time. */
export const timeValue = (iso) => (iso ? taipeiInputValue(iso) : '')
export const timePayload = (value) => (value ? fromTaipeiInput(value) : null)
