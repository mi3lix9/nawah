// The Feed's scroll area on the web: opens where I left off (the post I was at when I left this feed, else the `start`
// row), says which posts were on screen, and loads more near the end. The browser's scroll anchoring keeps my place
// as new posts arrive above.
import { useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react"
import { cn } from "../../ui/index.ts"
import type { FeedScrollerProps } from "./FeedScroller.tsx"

/** Feed → the post at the top of the screen as I last scrolled it, and how far below the edge it was. */
const places = new Map<string, { post: string; y: number }>()

export const FeedScroller = (o: FeedScrollerProps) => {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef(o)
  latest.current = o
  const observer = useRef<IntersectionObserver | null>(null)
  const watched = useRef(new WeakSet<Element>())
  const topOf = (el: Element) => el.getBoundingClientRect().top - ref.current!.getBoundingClientRect().top
  const toStart = () => {
    const el = ref.current!.querySelector("[data-feed-start]")
    ref.current!.scrollTop = el ? ref.current!.scrollTop + topOf(el) - o.inset : 0
  }
  const report = () => {
    const el = ref.current!
    // Hidden (the router keeps a page a moment after I leave it): nothing to measure.
    if (el.clientHeight === 0) return
    latest.current.onAway(el.scrollTop > 24)
    const at = [...el.querySelectorAll<HTMLElement>("[data-feed-post]")].find(
      (x) => topOf(x) + x.offsetHeight > latest.current.inset,
    )
    if (at) places.set(latest.current.id, { post: at.dataset.feedPost!, y: topOf(at) })
    if (el.scrollHeight - el.clientHeight - el.scrollTop < 800) latest.current.onEnd()
  }
  useImperativeHandle(o.handle, () => ({ toStart, toTop: () => void (ref.current!.scrollTop = 0) }))
  useLayoutEffect(() => {
    const el = ref.current!
    const place = places.get(o.id)
    const post = place && el.querySelector(`[data-feed-post="${CSS.escape(place.post)}"]`)
    if (post) el.scrollTop += topOf(post) - place.y
    else toStart()
    report()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.id])
  // A post was seen once most of it, or most of the screen, was it.
  useEffect(() => {
    const el = ref.current!
    observer.current ??= new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const root = e.rootBounds?.height ?? el.clientHeight
          if (!e.isIntersecting || (e.intersectionRatio < 0.6 && e.intersectionRect.height < root * 0.5)) continue
          observer.current!.unobserve(e.target)
          latest.current.onSeen((e.target as HTMLElement).dataset.seen!.split(" "))
        }
      },
      // What peeks out above the place I left off, under the bar and the pill, isn't seen yet.
      { root: el, rootMargin: `-${o.inset}px 0px 0px`, threshold: [0, 0.2, 0.4, 0.6] },
    )
    for (const x of el.querySelectorAll("[data-seen]"))
      if (!watched.current.has(x)) {
        watched.current.add(x)
        observer.current.observe(x)
      }
    report()
  }, [o.rows])
  useEffect(
    () => () => {
      observer.current?.disconnect()
      observer.current = null
      watched.current = new WeakSet()
    },
    [],
  )
  return (
    <div
      ref={ref}
      className={cn("feed-scroll min-h-0 flex-1 overflow-y-auto md:-mt-16", o.fade && "feed-scroll-pill")}
      onScroll={report}
    >
      <ul
        aria-label={o.label}
        className="mx-auto w-full max-w-[680px] px-3 pb-8 max-md:px-2"
        style={{ paddingTop: o.top }}
      >
        {o.rows.map((r) => (
          <li key={r.key} data-feed-start={r.key === o.start ? "" : undefined} className="pb-3 max-md:pb-2">
            {r.node}
          </li>
        ))}
      </ul>
    </div>
  )
}
