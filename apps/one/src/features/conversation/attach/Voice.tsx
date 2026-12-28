// A voice message. A tap on the microphone records until Send, with Pause and Discard beside it; holding it records
// while it is held: let go to send, slide toward the start to throw it away, slide up to let go and record on.
import { formatDuration } from "@nawah/client"
import { One } from "one"
import { Gestures, useGesture } from "one/gestures"
import { useEffect, useRef, useState } from "react"
import { useAudioPlayer, useAudioPlayerStatus } from "one/audio"
import { dir } from "../../../app/appearance.ts"
import { getUi, setUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { haptic } from "../../../motion/index.ts"
import { currentAccount } from "../../../session/account.ts"
import { cn, Icon, IconButton, press } from "../../../ui/index.ts"
import { keepFocus, PillRow } from "../composer/Over.tsx"
import { usePlaying } from "../message/playing.ts"
import { mic } from "./mic.ts"
import type { Picked } from "./picked.ts"
import { CANCEL_PX, releaseOf, SHORT_MS, slideOf } from "./press.ts"
import type { Take } from "./recorder.ts"
import { release } from "./release" // no extension: the platform file wins

/** The web listens to pointer events; native has none on a button, so a pan that starts after a short hold does it. */
const web = process.env.ONE_PLATFORM === "web"
/** Native's hold starts only then, so what was held is this much longer. */
const HOLD_MS = 200
/** A microphone that is allowed has started by then. */
const ASKS_MS = 600

export interface Recording {
  readonly mode: "hold" | "on" | "paused"
  readonly ms: number
  /** How far it slid toward the start. */
  readonly slide: number
  /** The system still asks whether it may: nothing is recorded yet. */
  readonly asking: boolean
}

export interface Voice {
  readonly rec: Recording | null
  readonly start: (mode: "hold" | "on") => void
  readonly slide: (dx: number, dy: number) => void
  readonly release: (ok: boolean) => void
  readonly send: () => void
  readonly discard: () => void
  readonly pause: () => void
  readonly resume: () => void
}

/** Keeps a recording where it was made, to be sent or thrown away there; not for somebody who signed in since. */
const keepVoice = (place: string, who: string | null, v: Picked) => {
  if (currentAccount() !== who) return release(v.uri)
  const old = getUi().voiceDrafts[place]
  if (old) release(old.uri)
  setUi((u) => ({ voiceDrafts: { ...u.voiceDrafts, [place]: v } }))
}
export const dropVoice = (place: string) =>
  setUi((u) => {
    const { [place]: _, ...voiceDrafts } = u.voiceDrafts
    return { voiceDrafts }
  })

interface At {
  live: boolean
  mode: Recording["mode"]
  /** When it last went on, and what was recorded up to then. */
  since: number
  before: number
  slide: number
  asking: boolean
  pressed: number
  /** Where it was started, by whom: that is where it goes, whatever is open by the time it is ready. */
  readonly place: string
  readonly who: string | null
  readonly take: Take<Picked> | null
}
const IDLE: At = {
  live: false,
  mode: "on",
  since: 0,
  before: 0,
  slide: 0,
  asking: false,
  pressed: 0,
  place: "",
  who: null,
  take: null,
}

export const useVoice = (on: {
  /** The draft key of the composer it is in. */
  readonly place: string
  /** Sends it from `place`; false when it can't. */
  readonly send: (place: string, voice: Picked) => boolean
  /** Let go too soon: say how it works. */
  readonly short: () => void
  /** The microphone isn't allowed, or didn't start. */
  readonly off: (denied: boolean) => void
}): Voice => {
  const [rec, setRec] = useState<Recording | null>(null)
  const latest = useRef(on)
  latest.current = on
  const at = useRef<At>(IDLE)
  const length = () => at.current.before + (at.current.mode === "paused" ? 0 : Date.now() - at.current.since)
  const show = () => {
    const { mode, slide, asking } = at.current
    setRec({ mode, ms: asking ? 0 : length(), slide, asking })
  }

  const running = rec !== null && rec.mode !== "paused"
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => at.current.live && show(), 200)
    return () => clearInterval(timer)
  }, [running])

  /** What it held is sent, waits where it was made, or is thrown away. */
  const over = (what: "send" | "wait" | "drop", held?: Promise<Picked | null>) => {
    const { live, take, place, who } = at.current
    if (!live || !take) return
    const short = length() < SHORT_MS
    at.current.live = false
    setRec(null)
    void (held ?? take.end(what !== "drop")).then((v) => {
      if (!v) return
      if (what === "drop" || (what === "wait" && short)) return release(v.uri)
      if (what === "send" && currentAccount() === who && latest.current.send(place, v)) return
      keepVoice(place, who, v)
    })
  }
  // Another conversation is open now, or none: the recording ends and waits in its own.
  useEffect(() => () => over("wait"), [on.place])

  return {
    rec,
    start: (mode) => {
      if (at.current.live) return
      const now = Date.now()
      // The microphone may be another composer's: what that one holds waits there.
      const take = mic.begin((held) => at.current === mine && over("wait", held))
      const mine: At = (at.current = {
        ...IDLE,
        live: true,
        mode,
        since: now,
        pressed: now,
        place: latest.current.place,
        who: currentAccount(),
        take,
      })
      show()
      haptic("select")
      // Allowed already, it starts within this; else the system is asking, and nothing is recorded yet.
      const asks = setTimeout(() => {
        if (at.current !== mine || !mine.live) return
        mine.asking = true
        show()
      }, ASKS_MS)
      void take.started.then(async (ok) => {
        clearTimeout(asks)
        mine.asking = false
        if (ok) {
          // The permission question took its time; the recording starts now.
          if (at.current === mine && mine.live && Date.now() - now > ASKS_MS) mine.since = Date.now()
          return
        }
        if (at.current === mine) {
          mine.live = false
          setRec(null)
        }
        const status = await One.Audio.getRecordingPermissionStatus().catch(() => "denied" as const)
        latest.current.off(status === "denied")
      })
    },
    slide: (dx, dy) => {
      if (!at.current.live || at.current.mode !== "hold") return
      const s = slideOf(dx, dy)
      if (s === "cancel") return over("drop")
      at.current.slide = Math.max(0, dx)
      if (s === "lock") {
        at.current.mode = "on"
        haptic("select")
      }
      show()
    },
    release: (ok) => {
      if (!at.current.live || at.current.mode !== "hold") return
      if (!ok) return over("drop")
      const what = releaseOf(Date.now() - at.current.pressed + (web ? 0 : HOLD_MS))
      if (what === "send") return over("send")
      if (what === "record on") {
        at.current.mode = "on"
        return show()
      }
      over("drop")
      latest.current.short()
    },
    send: () => over("send"),
    discard: () => over("drop"),
    pause: () => {
      if (!at.current.live || at.current.mode !== "on") return
      at.current.before = length()
      at.current.mode = "paused"
      show()
      void One.Audio.pauseRecording().catch(() => {})
    },
    resume: () => {
      if (!at.current.live || at.current.mode !== "paused") return
      at.current.since = Date.now()
      at.current.mode = "on"
      show()
      void One.Audio.resumeRecording().catch(() => {})
    },
  }
}

/** The round button at the end of an empty composer. It stays the same element while it is held. */
export const VoiceButton = ({ voice }: { voice: Voice }) => {
  const held = voice.rec?.mode === "hold"
  const from = useRef({ x: 0, y: 0 })
  /** A press that just ended also clicks. */
  const pressed = useRef(false)
  const toStart = (x: number) => (dir === "rtl" ? x - from.current.x : from.current.x - x)
  const hold = useGesture(
    Gestures.pan({
      enabled: !web,
      activateAfterLongPressMs: HOLD_MS,
      onStart: (e) => {
        from.current = { x: e.windowX, y: e.windowY }
        voice.start("hold")
      },
      onChange: (e) => voice.slide(toStart(e.windowX), from.current.y - e.windowY),
      onEnd: (_, success) => voice.release(success),
    }),
  )
  return (
    <div className="relative shrink-0">
      {held ? (
        <span
          aria-hidden="true"
          className="glass absolute end-0 bottom-19 flex w-13 flex-col items-center gap-1 rounded-pill py-3"
        >
          <Icon name="lock" size={20} />
          <Icon name="arrowUp" size={16} />
        </span>
      ) : null}
      <button
        ref={hold}
        type="button"
        aria-label={t(held ? "rec.letGo" : "rec.start")}
        {...(web ? { title: t("rec.start") } : {})}
        style={{ touchAction: "none" }}
        className={cn(
          "flex h-13 w-13 items-center justify-center rounded-pill bg-accent text-accent-ink select-none",
          press,
          held && "scale-125",
        )}
        onContextMenu={web ? keepFocus : undefined}
        onPointerDown={
          web
            ? (e) => {
                if (e.button !== 0) return
                ;(e.currentTarget as unknown as Element).setPointerCapture(e.pointerId)
                from.current = { x: e.clientX, y: e.clientY }
                pressed.current = true
                voice.start("hold")
              }
            : undefined
        }
        onPointerMove={web ? (e) => voice.slide(toStart(e.clientX), from.current.y - e.clientY) : undefined}
        onPointerUp={web ? () => voice.release(true) : undefined}
        onPointerCancel={web ? () => voice.release(false) : undefined}
        // The keyboard, a screen reader, and a tap on a phone.
        onClick={() => {
          if (pressed.current) pressed.current = false
          else voice.start("on")
        }}
      >
        <Icon name="mic" size={22} />
      </button>
    </div>
  )
}

/** One bar for each quarter of a second, in the shape of speech. */
const Bars = ({ ms, still }: { ms: number; still: boolean }) => {
  const n = 60
  const done = Math.floor(ms / 250) % n
  return (
    <span aria-hidden="true" className="flex h-7 min-w-0 flex-1 items-center gap-0.5 overflow-hidden text-accent-text">
      {Array.from({ length: n }, (_, i) => (
        <span
          key={i}
          className={cn("w-0.75 shrink-0 rounded-pill bg-current", (still || i > done) && "opacity-30")}
          style={{ height: 5 + Math.abs(Math.sin(i * 1.7) * 13 + Math.sin(i * 0.6) * 8) }}
        />
      ))}
    </span>
  )
}

/** In the pill's place while it records. */
export const RecordingPill = ({ voice, rec }: { voice: Voice; rec: Recording }) => {
  const clock = <span className="w-11 shrink-0 text-sub font-semibold tabular-nums">{formatDuration(rec.ms)}</span>
  const dot = (
    <span aria-hidden="true" className="mx-1.5 h-2.75 w-2.75 shrink-0 animate-pulse rounded-pill bg-danger-fill" />
  )
  if (rec.mode === "hold")
    return (
      <div
        role="status"
        aria-label={t(rec.asking ? "rec.asking" : "rec.on")}
        className="relative flex min-h-13 items-center gap-1 px-2"
      >
        {dot}
        {clock}
        <span
          className="flex min-h-hit flex-1 items-center justify-center gap-1.5 text-sub text-muted"
          style={{ opacity: Math.max(0.2, 1 - rec.slide / CANCEL_PX) }}
        >
          <Icon name="back" size={16} />
          {t("rec.slide")}
        </span>
      </div>
    )
  const paused = rec.mode === "paused"
  return (
    <>
      <PillRow
        icon={paused ? "pause" : "mic"}
        title={t(paused ? "rec.paused" : rec.asking ? "rec.asking" : "rec.on")}
        sub={t(paused ? "rec.pausedText" : rec.asking ? "rec.askingText" : "rec.onText")}
      />
      <div className="relative flex items-center p-1">
        <IconButton label={t("rec.discard")} icon="trash" onClick={voice.discard} />
        {paused || rec.asking ? null : dot}
        {clock}
        <Bars ms={rec.ms} still={paused || rec.asking} />
        {paused ? (
          <IconButton label={t("rec.more")} icon="mic" onClick={voice.resume} />
        ) : (
          <IconButton label={t("rec.pause")} icon="pause" onClick={voice.pause} />
        )}
      </div>
    </>
  )
}

/** In the pill's place while a recording waits: it can be listened to, sent (the round button) or thrown away. */
export const KeptPill = ({ v, onDiscard }: { v: Picked; onDiscard: () => void }) => {
  const player = useAudioPlayer(v.uri)
  const s = useAudioPlayerStatus(player)
  usePlaying(s.playing, () => player.pause())
  return (
    <>
      <PillRow icon="mic" title={t("rec.kept")} sub={t("rec.keptText")} />
      <div className="relative flex items-center p-1">
        <IconButton label={t("rec.discard")} icon="trash" onClick={onDiscard} />
        <IconButton
          label={t(s.playing ? "media.pause" : "media.play")}
          icon={s.playing ? "pause" : "play"}
          onClick={() => {
            if (s.playing) return player.pause()
            if (s.didJustFinish) void player.seekTo(0)
            player.play()
          }}
        />
        <span className="w-11 shrink-0 text-sub font-semibold tabular-nums">
          {formatDuration(s.playing ? s.currentTime * 1000 : (v.durationMs ?? 0))}
        </span>
        <Bars ms={0} still />
      </div>
    </>
  )
}
