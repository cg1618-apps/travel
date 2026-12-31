/** Classes and small checks the trip page's pieces share. */

import { ApiError } from '../../api/client'

export const inputClass = 'rounded-md border border-border bg-canvas px-2 py-1.5 text-sm text-text min-w-0'
export const smallButton = 'rounded-md border border-border-strong px-3 text-sm text-text-muted'
export const editButton = 'px-1 text-xs text-text-faint hover:text-text'

export const hasStatus = (error, status) => error instanceof ApiError && error.status === status

/** A 去程, 回程 or day on the page, which 目錄 scrolls to just under the header. */
export const partId = (key) => `part-${key}`
export const sectionClass = 'mt-6 scroll-mt-[calc(var(--nav-h)+var(--trip-header-h,0px)+0.75rem)]'
