// Mounts for rich messages: media URLs, the audio and voice player, the attach sheet's drag.
import { NawahClient } from "@nawah/client"
import { Effect, Queue, Schema, Stream } from "effect"
import { Mount } from "effect/ui"

/**
 * Points an <img>, <video>, <audio> or <a> at a media file: resolves its URL (a ticket URL on a real server, a blob:
 * URL in the fake). A ticket expires, so a link refreshes its URL as a click begins and a video when it fails to
 * play. A failure marks the element `data-broken`. Reports nothing.
 */
export const MediaSrc = Mount.makeStream("MediaSrc", { args: { id: Schema.String } }, (node: HTMLElement, { id }) =>
  Stream.callback<never>(
    Effect.fnUntraced(function* () {
      const client = yield* NawahClient
      const resolve = () => Effect.runPromise(client.mediaUrl(id as never).pipe(Effect.option))
      const point = (url: string) => {
        if (node instanceof HTMLAnchorElement) node.href = url
        else (node as HTMLImageElement).src = url
      }
      const url = yield* client.mediaUrl(id as never).pipe(Effect.option)
      if (url._tag === "None") return node.setAttribute("data-broken", "")
      point(url.value)
      let onEvent: ((e: Event) => void) | null = null
      let types: Array<string> = []
      if (node instanceof HTMLAnchorElement) {
        // Refresh the href as the click begins (pointer or keyboard focus), so the click itself stays a real user
        // click: a re-dispatched one after an await can be blocked as a popup.
        types = ["pointerdown", "focus"]
        onEvent = () =>
          void resolve().then((u) => (u._tag === "None" ? node.setAttribute("data-broken", "") : point(u.value)))
      } else if (node instanceof HTMLVideoElement) {
        types = ["error"]
        let last = 0
        onEvent = () => {
          if (Date.now() - last < 5000) return // a file that really is broken doesn't loop
          last = Date.now()
          const at = node.currentTime
          void resolve().then((u) => {
            if (u._tag === "None") return
            point(u.value)
            node.currentTime = at
            void node.play().catch(() => {})
          })
        }
      }
      if (onEvent) {
        const handler = onEvent
        for (const t of types) node.addEventListener(t, handler)
        yield* Effect.addFinalizer(() => Effect.sync(() => types.forEach((t) => node.removeEventListener(t, handler))))
      }
    }),
  ),
)

let playing: HTMLAudioElement | null = null

/** `0:07` for a player's clock. */
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`

/**
 * A voice or audio player drawn by the view: a `[data-play]` button toggles it, a click on `[data-seek]` seeks. The
 * mount sets `data-playing` and `--progress` (0–1) on the node, and the time left on its `[data-clock]` element's
 * attribute (shown by CSS, so a render never fights it). One plays at a time. The audio loads on the first play.
 */
export const PlayAudio = Mount.makeStream("PlayAudio", { args: { id: Schema.String } }, (node: HTMLElement, { id }) =>
  Stream.callback<never>(
    Effect.fnUntraced(function* () {
      const client = yield* NawahClient
      let audio: HTMLAudioElement | null = null
      const sync = () => {
        if (!audio) return
        const d = Number.isFinite(audio.duration) ? audio.duration : 0
        node.style.setProperty("--progress", String(d > 0 ? audio.currentTime / d : 0))
        node.toggleAttribute("data-playing", !audio.paused)
        const el = node.querySelector("[data-clock]")
        if (d > 0 && el)
          el.setAttribute("data-clock", clock(audio.paused && audio.currentTime === 0 ? d : d - audio.currentTime))
      }
      // null when the URL can't be resolved: nothing is cached, so the next click tries again.
      const load = async () => {
        if (audio) return audio
        const url = await Effect.runPromise(client.mediaUrl(id as never).pipe(Effect.option))
        if (url._tag === "None") return null
        const a = new Audio(url.value)
        for (const ev of ["timeupdate", "play", "pause", "loadedmetadata"]) a.addEventListener(ev, sync)
        a.addEventListener("ended", () => ((a.currentTime = 0), sync()))
        // An expired ticket fails the audio: the next click resolves a new one.
        a.addEventListener("error", () => void (audio === a && (audio = null)))
        audio = a
        return a
      }
      const onClick = async (e: MouseEvent) => {
        const target = e.target instanceof Element ? e.target : null
        const play = target?.closest("[data-play]")
        const seek = target?.closest("[data-seek]")
        if (play) {
          const a = await load()
          if (!a) return
          if (a.paused) {
            if (playing && playing !== a) playing.pause()
            playing = a
            void a.play()
          } else a.pause()
        } else if (seek instanceof HTMLElement) {
          const a = await load()
          if (!a) return
          const box = seek.getBoundingClientRect()
          const rtl = getComputedStyle(seek).direction === "rtl"
          const x = rtl ? box.right - e.clientX : e.clientX - box.left
          if (Number.isFinite(a.duration)) a.currentTime = Math.max(0, Math.min(1, x / box.width)) * a.duration
          sync()
        }
      }
      node.addEventListener("click", onClick)
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          node.removeEventListener("click", onClick)
          audio?.pause()
        }),
      )
    }),
  ),
)

/**
 * The attach sheet's grip (phone): the sheet follows a vertical drag; letting go past 60 px reports "up" or "down".
 * The sheet is the closest `[data-attach-sheet]`.
 */
export const DragSheet = Mount.makeStream("DragSheet", { args: {} }, (node: HTMLElement) =>
  Stream.callback<"up" | "down">(
    Effect.fnUntraced(function* (queue) {
      let start: number | null = null
      let dy = 0
      const sheet = () => node.closest<HTMLElement>("[data-attach-sheet]")
      const onDown = (e: PointerEvent) => {
        start = e.clientY
        dy = 0
        node.setPointerCapture(e.pointerId)
        const s = sheet()
        if (s) s.style.transition = "none"
      }
      const onMove = (e: PointerEvent) => {
        if (start === null) return
        dy = e.clientY - start
        const s = sheet()
        if (s) s.style.transform = dy > 0 ? `translateY(${dy}px)` : ""
      }
      const onUp = () => {
        if (start === null) return
        start = null
        const s = sheet()
        if (s) {
          s.style.transition = ""
          s.style.transform = ""
        }
        if (dy < -60) Queue.offerUnsafe(queue, "up")
        else if (dy > 60) Queue.offerUnsafe(queue, "down")
      }
      node.addEventListener("pointerdown", onDown)
      node.addEventListener("pointermove", onMove)
      node.addEventListener("pointerup", onUp)
      node.addEventListener("pointercancel", onUp)
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          node.removeEventListener("pointerdown", onDown)
          node.removeEventListener("pointermove", onMove)
          node.removeEventListener("pointerup", onUp)
          node.removeEventListener("pointercancel", onUp)
        }),
      )
    }),
  ),
)
