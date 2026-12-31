/**
 * The parts of a 來回 or 多日 trip, to jump between: a bar beside the entries
 * on a wide screen, a row in the sticky header on a narrow one. Each shows its
 * whole title, or 去程 / Day 1 when it has none, and its date.
 */

const jumpTo = (id) => {
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' })
}

const item = 'text-left text-text-muted hover:text-text'

export function ContentsBar({ parts }) {
  return (
    <nav
      aria-label="目錄"
      className="sticky top-[calc(var(--nav-h)+var(--trip-header-h,0px)+1.5rem)] mt-6 hidden max-h-[calc(100vh-var(--nav-h)-var(--trip-header-h,0px)-3rem)] self-start overflow-y-auto border-l border-border lg:block"
    >
      <ul className="m-0 list-none p-0">
        {parts.map((part) => (
          <li key={part.id}>
            <button
              type="button"
              onClick={() => jumpTo(part.id)}
              className={`${item} w-full px-3 py-1.5`}
              style={{ minHeight: 0 }}
            >
              <span className="block break-words text-sm">{part.title}</span>
              {part.date && (
                <span className="block text-xs tabular-nums text-text-faint">{part.date}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export function ContentsRow({ parts }) {
  return (
    <nav aria-label="目錄（橫列）" className="mt-1 flex gap-2 overflow-x-auto lg:hidden">
      {parts.map((part) => (
        <button
          key={part.id}
          type="button"
          onClick={() => jumpTo(part.id)}
          className={`${item} shrink-0 whitespace-nowrap rounded-sm bg-surface-2 px-2 text-xs tabular-nums`}
          style={{ minHeight: 28 }}
        >
          {[part.title, part.date].filter(Boolean).join(' · ')}
        </button>
      ))}
    </nav>
  )
}
