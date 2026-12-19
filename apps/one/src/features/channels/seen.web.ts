// The Feed's "Mark read as I scroll": a post card counts as seen once most of it has been on screen.
import { useEffect, useRef } from "react"

export const useSeen = (enabled: boolean, onSeen: (postId: string) => void) => {
  const observer = useRef<IntersectionObserver | null>(null)
  const latest = useRef(onSeen)
  latest.current = onSeen
  useEffect(() => () => observer.current?.disconnect(), [])
  const get = () =>
    (observer.current ??= new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            const id = (e.target as HTMLElement).dataset["seen"]
            if (id) latest.current(id)
            observer.current?.unobserve(e.target)
          }
      },
      { threshold: 0.6 },
    ))
  return (el: unknown) => {
    if (enabled && el instanceof HTMLElement) get().observe(el)
  }
}
