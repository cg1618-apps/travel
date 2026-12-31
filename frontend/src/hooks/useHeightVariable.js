import { useLayoutEffect, useRef } from 'react'

/**
 * Keeps the CSS variable `name` on the page's root at the height of the element
 * the returned ref is on. What sticks beneath a sticky header, or scrolls to
 * just under it, needs that height, and a trip's header has no fixed one.
 */
export function useHeightVariable(name) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const root = document.documentElement
    const measure = () => root.style.setProperty(name, `${ref.current?.offsetHeight ?? 0}px`)
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(ref.current)
    return () => {
      observer?.disconnect()
      root.style.removeProperty(name)
    }
  }, [name])
  return ref
}
