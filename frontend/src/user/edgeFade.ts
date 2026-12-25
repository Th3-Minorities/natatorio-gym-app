import { useCallback, useEffect, useRef } from 'react'

/** For a row that scrolls sideways: sets data-fade while more of it is past the right edge, so the CSS fades that edge. */
export function useEdgeFade<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const update = useCallback(() => {
    const row = ref.current
    if (row) row.toggleAttribute('data-fade', row.scrollLeft + row.clientWidth < row.scrollWidth - 1)
  }, [])
  // After every render, since the chips can change.
  useEffect(update)
  // When the phone turns.
  useEffect(() => {
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [update])
  return { ref, onScroll: update, update }
}
