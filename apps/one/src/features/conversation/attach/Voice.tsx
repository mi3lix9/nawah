// Hold the mic (an empty composer's send circle) to record; slide toward the start to cancel; let go to send.
import { formatDuration } from "@nawah/client"
import { Gestures, useGesture } from "one/gestures"
import { useEffect, useRef, useState } from "react"
import { t } from "../../../i18n.ts"
import { dir } from "../../../app/appearance.ts"
import { cn, Icon, useToast } from "../../../ui/index.ts"
import { GlassFill } from "../../../ui/GlassFill"
import { startRecording, stopRecording } from "./pick.ts"
import type { Picked } from "./picked.ts"
import { voiceRecorder } from "./recorder.ts"

/** How far (px) toward the start a slide cancels. */
const CANCEL_PX = 90

/** The web listens to pointer events; native has none on a button, so a pan that starts after a short hold does it. */
const web = process.env.ONE_PLATFORM === "web"

/** The one microphone: a release before it has started stops it as soon as it does. */
const mic = voiceRecorder({ start: startRecording, stop: stopRecording })

export type Recording = { readonly ms: number; readonly slide: number } | null

/** The mic circle; `onState` drives the strip that replaces the composer pill while it records. */
export const VoiceButton = ({
  onSend,
  onState,
}: {
  onSend: (voice: Picked) => void
  onState: (r: Recording) => void
}) => {
  const toast = useToast()
  const [on, setOn] = useState(false)
  const at = useRef({ x: 0, start: 0, slide: 0, live: false })
  const rtl = useRef(false)

  useEffect(() => {
    if (!on) return
    const timer = setInterval(
      // A tick can land after finish() cleared the strip and before this effect's cleanup runs.
      () => at.current.live && onState({ ms: Date.now() - at.current.start, slide: at.current.slide }),
      200,
    )
    return () => clearInterval(timer)
  }, [on, onState])

  const finish = (send: boolean) => {
    if (!at.current.live) return
    at.current.live = false
    setOn(false)
    onState(null)
    void mic.end(send).then((v) => v && onSend(v))
  }

  // Unmounted mid-press: let go of the mic.
  useEffect(
    () => () => {
      if (!at.current.live) return
      at.current.live = false
      void mic.end(false)
    },
    [],
  )

  const begin = (x: number, isRtl: boolean) => {
    rtl.current = isRtl
    const press: typeof at.current = (at.current = { x, start: Date.now(), slide: 0, live: true })
    onState({ ms: 0, slide: 0 })
    setOn(true)
    void mic.begin().then((ok) => {
      if (ok) return
      if (at.current === press) {
        press.live = false
        setOn(false)
        onState(null)
      }
      toast(t("voice.denied"))
    })
  }

  const move = (dx: number) => {
    if (!at.current.live) return
    at.current.slide = Math.max(0, rtl.current ? dx : -dx)
    if (at.current.slide > CANCEL_PX) finish(false)
  }

  const hold = useGesture(
    Gestures.pan({
      enabled: !web,
      activateAfterLongPressMs: 200,
      onStart: (e) => begin(e.windowX, dir === "rtl"),
      onChange: (e) => move(e.windowX - at.current.x),
      onEnd: (_, success) => finish(success),
    }),
  )

  return (
    <button
      ref={hold}
      type="button"
      aria-label={t("voice.hold")}
      style={{ touchAction: "none" }}
      className={cn(
        "glass glass-send inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--muted)] transition-transform select-none",
        on && "scale-125 bg-[var(--accent)] text-[var(--accent-ink)]",
      )}
      onPointerDown={
        web
          ? (e) => {
              const el = e.currentTarget as unknown as {
                setPointerCapture?: (id: number) => void
                closest?: (s: string) => unknown
              }
              el.setPointerCapture?.(e.pointerId)
              begin(e.clientX, Boolean(el.closest?.('[dir="rtl"]')))
            }
          : undefined
      }
      onPointerMove={web ? (e) => move(e.clientX - at.current.x) : undefined}
      onPointerUp={web ? () => finish(true) : undefined}
      onPointerCancel={web ? () => finish(false) : undefined}
    >
      <Icon name="mic" size={20} />
    </button>
  )
}

/** In place of the pill while recording: a red dot, the time, and "‹ Slide to cancel" that follows the finger. */
export const RecordingStrip = ({ r }: { r: NonNullable<Recording> }) => (
  <div
    role="status"
    data-glass=""
    className="glass relative flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-3xl px-4"
  >
    <GlassFill radius={24} strong />
    <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-[var(--danger)]" />
    <span className="w-12 text-sm tabular-nums">{formatDuration(r.ms)}</span>
    <span
      className="flex flex-1 items-center justify-center gap-1 text-sm text-[var(--muted)]"
      style={{ opacity: Math.max(0.2, 1 - r.slide / CANCEL_PX) }}
    >
      <Icon name="chevronLeft" size={16} className="rtl:-scale-x-100" />
      {t("voice.cancel")}
    </span>
  </div>
)
