'use client'
import { useCallback, useEffect, useRef, useState } from 'react'

const DURATION_MS = 200
const CLOSE_DISTANCE = 110 // px dragged to close
const FLICK_DISTANCE = 40 // a faster flick closes from this far
const FLICK_SPEED = 0.5 // px per ms
const SHEET_QUERY = '(max-width: 639px)' // Tailwind's sm breakpoint: below it the panel is a bottom sheet

const hasMatchMedia = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
const canAnimate = () => hasMatchMedia() && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
const isSheetNow = () => hasMatchMedia() && window.matchMedia(SHEET_QUERY).matches

// The sliding of the game detail panel: it slides in from the right (from the
// bottom on a phone, where it is a sheet) and out again, and can be dragged
// away — down on a phone, right on a wider touchscreen. With reduced motion
// (or no matchMedia) it appears and closes instantly, as before.
export function useSlidePanel(onClose: () => void) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [animate] = useState(canAnimate)
  const [shown, setShown] = useState(!animate)
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const [sheet, setSheet] = useState(isSheetNow)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const closing = useRef(false)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })

  // one painted frame at the hidden position first, so the slide-in has somewhere to start
  useEffect(() => {
    if (shown || closing.current) return // slide in once; hiding to close must not slide it back in
    let inner = 0
    const outer = requestAnimationFrame(() => { inner = requestAnimationFrame(() => setShown(true)) })
    return () => { cancelAnimationFrame(outer); cancelAnimationFrame(inner) }
  }, [shown])

  useEffect(() => {
    if (!hasMatchMedia()) return
    const mq = window.matchMedia(SHEET_QUERY)
    const update = () => setSheet(mq.matches)
    mq.addEventListener?.('change', update)
    return () => mq.removeEventListener?.('change', update)
  }, [])

  useEffect(() => () => clearTimeout(closeTimer.current), [])

  const requestClose = useCallback(() => {
    if (!animate) { onCloseRef.current(); return }
    closing.current = true
    setShown(false)
    setDrag(null)
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => onCloseRef.current(), DURATION_MS)
  }, [animate])

  useEffect(() => {
    const el = panelRef.current
    if (!el) return
    let start: { x: number; y: number; t: number } | null = null
    let locked = false

    const onStart = (e: TouchEvent) => {
      const t = e.touches[0]
      // horizontal scrollers (the moves chart) and text fields keep their own gestures
      if (e.touches.length !== 1 || !t || (e.target as Element | null)?.closest?.('.overflow-x-auto, input, textarea, [contenteditable]')) { start = null; return }
      start = { x: t.clientX, y: t.clientY, t: Date.now() }
      locked = false
    }
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0]
      if (!start || !t) return
      const dx = t.clientX - start.x, dy = t.clientY - start.y
      const asSheet = isSheetNow()
      if (!locked) {
        if (Math.abs(dx) + Math.abs(dy) < 8) return
        // a sheet is dragged down from the top of its scroll; a side panel is dragged right
        const closing = asSheet ? dy > 0 && Math.abs(dy) > Math.abs(dx) && el.scrollTop <= 0 : dx > 0 && Math.abs(dx) > Math.abs(dy)
        if (!closing) { start = null; return }
        locked = true
      }
      if (e.cancelable) e.preventDefault()
      setDrag(asSheet ? { x: 0, y: Math.max(0, dy) } : { x: Math.max(0, dx), y: 0 })
    }
    const onEnd = (e: TouchEvent) => {
      const t = e.changedTouches[0]
      if (!start || !locked || !t) { start = null; return }
      const dist = isSheetNow() ? t.clientY - start.y : t.clientX - start.x
      const speed = dist / Math.max(1, Date.now() - start.t)
      start = null
      locked = false
      if (dist > CLOSE_DISTANCE || (dist > FLICK_DISTANCE && speed > FLICK_SPEED)) requestClose()
      else setDrag(null)
    }
    const onCancel = () => { start = null; locked = false; setDrag(null) }

    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd)
    el.addEventListener('touchcancel', onCancel)
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onCancel)
    }
  }, [requestClose])

  const hidden = sheet ? 'translateY(100%)' : 'translateX(100%)'
  const transform = !shown ? hidden : drag ? `translate(${drag.x}px, ${drag.y}px)` : 'translate(0, 0)'
  const pulled = drag ? Math.max(drag.x, drag.y) : 0
  const panelStyle = animate
    ? { transform, transition: drag ? 'none' : `transform ${DURATION_MS}ms ease-out`, willChange: 'transform' as const }
    : undefined
  const scrimStyle = animate
    ? { opacity: shown ? Math.max(0, 1 - pulled / 400) : 0, transition: drag ? 'none' : `opacity ${DURATION_MS}ms ease-out` }
    : undefined

  return { panelRef, requestClose, panelStyle, scrimStyle }
}
