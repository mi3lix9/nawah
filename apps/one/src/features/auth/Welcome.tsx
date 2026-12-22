// The story-style welcome: four slides about Nawah, then Get started or I have an account.
import type { ServerInfo } from "@nawah/contracts"
import { type ReactNode, useCallback, useEffect } from "react"
import { t } from "../../i18n.ts"
import { Button, cn } from "../../ui/index.ts"
import { frame, ServerMark } from "./Brand.tsx"
import { Lottie } from "./Lottie.tsx"
import { useReducedMotion, useStoryKeys } from "./story.ts"

/** Where the story is; AuthView keeps it, so Back from a form returns to the same slide. */
export interface StoryState {
  /** The slide on screen and how long it has played (ms). */
  readonly slide: number
  readonly elapsed: number
  /** Held down or paused with Space. */
  readonly paused: boolean
  /** How long the current press has been held (ms), null without one: a long hold only pauses. */
  readonly heldMs: number | null
}
export const storyStart: StoryState = { slide: 0, elapsed: 0, paused: false, heldMs: null }

const STORY_SLIDES = 4
const STORY_MS = 5000
/** A press held this long only pauses the story; shorter is a tap. */
const STORY_HOLD_MS = 250

const LOTTIES = ["s1-chats", "s2-threads", "s3-bot", "s4-approve"]
const slideText = [
  ["onboard.s1.title", "onboard.s1.body"],
  ["onboard.s2.title", "onboard.s2.body"],
  ["onboard.s3.title", "onboard.s3.body"],
  ["onboard.s4.title", "onboard.s4.body"],
] as const

export const Welcome = ({
  state: a,
  set,
  info,
  serverLine,
  onSignUp,
  onSignIn,
}: {
  state: StoryState
  set: (change: (a: StoryState) => StoryState) => void
  info: ServerInfo
  serverLine: ReactNode
  onSignUp: () => void
  onSignIn: () => void
}) => {
  const still = useReducedMotion()
  const patch = useCallback(
    (p: Partial<StoryState> | ((a: StoryState) => Partial<StoryState>)) =>
      set((a) => ({ ...a, ...(typeof p === "function" ? p(a) : p) })),
    [set],
  )
  const plays = (!a.paused || a.heldMs !== null) && !still && !(a.slide === STORY_SLIDES - 1 && a.elapsed >= STORY_MS)
  useEffect(() => {
    if (!plays) return
    let last = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const delta = now - last
      last = now
      patch((a) => {
        // Held down: count the hold, not the slide.
        if (a.paused && a.heldMs !== null) return { heldMs: a.heldMs + delta }
        const elapsed = a.elapsed + delta
        if (elapsed < STORY_MS) return { elapsed }
        return a.slide < STORY_SLIDES - 1 ? { slide: a.slide + 1, elapsed: 0 } : { elapsed: STORY_MS }
      })
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [plays, patch])

  const move = useCallback(
    (by: number, tap = false) =>
      patch((a) =>
        tap && (a.heldMs ?? 0) >= STORY_HOLD_MS
          ? { heldMs: null }
          : { slide: Math.min(STORY_SLIDES - 1, Math.max(0, a.slide + by)), elapsed: 0, heldMs: null },
      ),
    [patch],
  )
  const togglePause = useCallback(() => patch((a) => ({ paused: !a.paused, heldMs: null })), [patch])
  useStoryKeys(true, move, togglePause)
  /** `left`: released off the slide, so no click follows and the hold is forgotten. */
  const hold = (held: boolean, left = false) =>
    patch((a) => ({ paused: held, heldMs: held ? 0 : left ? null : a.heldMs }))

  const last = a.slide === STORY_SLIDES - 1
  const fill = (i: number) => (i < a.slide ? 1 : i > a.slide ? 0 : still ? 1 : Math.min(1, a.elapsed / STORY_MS))
  const [title, text] = slideText[a.slide]!
  return (
    <section
      aria-label={t("auth.sub")}
      className={cn(frame, "relative h-full overflow-hidden md:h-[min(780px,calc(100dvh-32px))]")}
    >
      <div className="flex gap-1 px-3 pt-3" aria-hidden="true">
        {Array.from({ length: STORY_SLIDES }, (_, i) => (
          <span key={i} className="h-[3px] flex-1 overflow-hidden rounded-full bg-[var(--rule)]">
            <span className="block h-full bg-[var(--accent)]" style={{ width: `${fill(i) * 100}%` }} />
          </span>
        ))}
      </div>
      <div className="flex h-12 items-center justify-between px-3">
        <ServerMark info={info} />
        {last ? null : (
          <Button
            variant="ghost"
            className="h-8 px-3"
            onClick={() => patch({ slide: STORY_SLIDES - 1, elapsed: STORY_MS })}
          >
            {t("onboard.skip")}
          </Button>
        )}
      </div>
      <div
        className="relative flex flex-1 flex-col select-none"
        onPointerDown={() => hold(true)}
        onPointerUp={() => hold(false)}
        onPointerLeave={() => hold(false, true)}
        onPointerCancel={() => hold(false, true)}
      >
        <div
          className="flex flex-1 items-center justify-center px-6"
          role="group"
          aria-label={t("onboard.step", { n: a.slide + 1, total: STORY_SLIDES })}
        >
          {/* The web's animation sits on a light tile so its baked-in colours read in dark mode; native draws an icon
                in the theme's colours instead, so its tile follows the theme. */}
          <div
            className={cn(
              "rounded-[28px] p-3 transition-opacity",
              process.env.ONE_PLATFORM === "web" ? "bg-[#f4f4f5]" : "bg-[var(--surface-2)]",
              a.paused && "opacity-85",
            )}
          >
            <Lottie
              name={LOTTIES[a.slide]!}
              loop
              playing={!a.paused}
              still={still}
              className="block size-[min(250px,34dvh)]"
            />
          </div>
        </div>
        <div className="px-6 pb-4 text-center">
          <h1 className="text-2xl font-bold">{t(title)}</h1>
          <p className="mt-2 text-[15px] text-[var(--muted)]">{t(text)}</p>
        </div>
        {/* Tap zones over the slide: the start half goes back, the end half forward (mirrored in Arabic). */}
        <button
          type="button"
          aria-label={t("onboard.back")}
          className="absolute inset-y-0 start-0 w-1/2 cursor-default outline-none"
          onClick={() => move(-1, true)}
        />
        <button
          type="button"
          aria-label={t("onboard.next")}
          className="absolute inset-y-0 end-0 w-1/2 cursor-default outline-none"
          onClick={() => move(1, true)}
        />
      </div>
      <div className="flex flex-col gap-2 px-6 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {serverLine ? <div className="pb-1">{serverLine}</div> : null}
        <Button variant="primary" className="h-11" onClick={onSignUp}>
          {t("onboard.getStarted")}
        </Button>
        <Button variant="secondary" className="h-11" onClick={onSignIn}>
          {t("onboard.haveAccount")}
        </Button>
      </div>
    </section>
  )
}
