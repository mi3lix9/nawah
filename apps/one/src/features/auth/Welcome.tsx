// The welcome: what the app is for, in four short scenes, over the two ways in. The scenes go on by themselves until
// someone pauses them, holds one, or the last one ends; the buttons never move.
import type { ServerInfo } from "@nawah/contracts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useLayout } from "../../app/layout.ts"
import { t } from "../../i18n.ts"
import { useReducedMotion } from "../../motion/index.ts"
import { Button, cn, IconButton } from "../../ui/index.ts"
import { SCENES } from "./Scenes.tsx"
import { LanguageButton, ServerMark, START_TOP, StartGround } from "./StartPage.tsx"
import { useStoryKeys } from "./storyKeys.ts"

const WORDS = [
  ["start.s1", "start.s1Sub"],
  ["start.s2", "start.s2Sub"],
  ["start.s3", "start.s3Sub"],
  ["start.s4", "start.s4Sub"],
] as const
const LAST = WORDS.length - 1
const SCENE_MS = 5000

/** How much of the scene on screen has played, in ms, kept through a pause. */
const usePlaying = (at: number, playing: boolean, next: () => void) => {
  const played = useRef({ at, ms: 0 })
  if (played.current.at !== at) played.current = { at, ms: 0 }
  const then = useRef(next)
  then.current = next
  useEffect(() => {
    if (!playing) return
    const from = Date.now()
    const timer = setTimeout(() => then.current(), SCENE_MS - played.current.ms)
    return () => {
      clearTimeout(timer)
      if (played.current.at === at) played.current.ms = Math.min(SCENE_MS, played.current.ms + Date.now() - from)
    }
  }, [at, playing])
}

export const Welcome = ({
  info,
  serverLine,
  onStart,
  onSignIn,
}: {
  info: ServerInfo
  serverLine: ReactNode
  onStart: () => void
  onSignIn: () => void
}) => {
  const { size, width } = useLayout()
  const still = useReducedMotion()
  const [at, setAt] = useState(0)
  const [paused, setPaused] = useState(false)
  const [held, setHeld] = useState(false)
  const [ended, setEnded] = useState(false)
  const playing = !paused && !held && !still && !ended
  usePlaying(at, playing, () => (at < LAST ? setAt(at + 1) : setEnded(true)))
  const go = (to: number) => {
    setEnded(false)
    setAt(Math.min(LAST, Math.max(0, to)))
  }
  const toggle = () => {
    if (ended) go(0)
    else setPaused(!paused)
  }
  useStoryKeys((by) => go(at + by), toggle)
  // A long press only holds the scene; a tap goes on.
  const pressedAt = useRef(0)
  const tap = (by: number) => {
    if (Date.now() - pressedAt.current < 250) go(at + by)
  }

  const wide = size === "short" && width >= 640
  const card = size !== "compact" && size !== "short"
  const Scene = SCENES[at]!
  const stopped = paused || ended
  return (
    <StartGround card={card}>
      <section
        aria-label={t("start.tour")}
        className={cn(
          "relative flex w-full flex-auto flex-col px-5 text-ink",
          card && "glass max-h-180 w-110 rounded-sheet px-8 pb-8",
          wide && "mx-auto max-w-210",
        )}
        style={card ? { paddingTop: 16 } : { paddingTop: START_TOP }}
      >
        <header className="-mx-2 flex min-h-hit shrink-0 items-center gap-2">
          <ServerMark info={info} />
          <span className="flex-1" />
          <LanguageButton />
        </header>
        <div className={cn("flex flex-auto", wide ? "flex-row items-stretch gap-8" : "flex-col")}>
          <div className={cn("relative flex min-h-60 flex-col", wide ? "min-w-0 flex-1" : "flex-auto")}>
            <div className="-mx-2 flex shrink-0 items-center gap-1" role="group" aria-label={t("start.tour")}>
              {WORDS.map(([title], i) => (
                <button
                  key={title}
                  type="button"
                  aria-label={t(title)}
                  aria-current={i === at ? "step" : undefined}
                  className="flex h-hit flex-1 items-center rounded-tight"
                  onClick={() => go(i)}
                >
                  <span className="block h-1 w-full overflow-hidden rounded-pill bg-control">
                    <span
                      key={i === at ? `now ${at}` : "rest"}
                      className={cn(
                        "block h-full rounded-pill bg-accent",
                        i < at || (i === at && (still || ended)) ? "w-full" : i === at ? "start-fill" : "w-0",
                      )}
                      {...(i === at && !still && !ended
                        ? {
                            style: {
                              animationDuration: `${SCENE_MS}ms`,
                              animationPlayState: playing ? "running" : "paused",
                            },
                          }
                        : {})}
                    />
                  </span>
                </button>
              ))}
              {still ? null : (
                <IconButton
                  label={t(stopped ? "start.play" : "start.pause")}
                  icon={stopped ? "play" : "pause"}
                  size={18}
                  // The row hangs 8 over its box, where Android takes no touch: it is that much wider on the other side.
                  className={process.env.ONE_PLATFORM === "web" ? undefined : "-ms-2 w-13 ps-2"}
                  onClick={toggle}
                />
              )}
            </div>
            <div
              key={at}
              aria-hidden="true"
              inert
              className="mx-auto flex min-h-0 w-full max-w-85 flex-1 flex-col justify-center gap-2 overflow-hidden"
            >
              <Scene />
            </div>
            {/* The start half goes back, the end half on. Extras: the bars above are the buttons for it. */}
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-11 bottom-0 flex"
              onPointerDown={() => {
                pressedAt.current = Date.now()
                setHeld(true)
              }}
              onPointerUp={() => setHeld(false)}
              onPointerLeave={() => setHeld(false)}
              onPointerCancel={() => setHeld(false)}
            >
              <div className="flex-1" onClick={() => tap(-1)} />
              <div className="flex-1" onClick={() => tap(1)} />
            </div>
          </div>
          <div
            className={cn(
              "flex shrink-0 flex-col",
              card ? "" : wide ? "min-w-0 flex-1 justify-center py-3" : "-mx-5 rounded-t-sheet bg-pane px-5",
            )}
            style={card || wide ? {} : { paddingBottom: "max(20px, calc(8px + env(safe-area-inset-bottom)))" }}
          >
            <div className={cn("flex flex-col gap-1.5 text-center", wide ? "pb-3" : "min-h-30 pt-4 pb-5")}>
              <h1 className={cn("m-0 leading-tight font-bold", wide ? "text-title" : "text-page")}>
                {t(WORDS[at]![0])}
              </h1>
              <p className="m-0 text-body text-balance text-ink-2">{t(WORDS[at]![1])}</p>
            </div>
            <div className="flex flex-col gap-2">
              <Button variant="main" wide onClick={onStart}>
                {t("start.getStarted")}
              </Button>
              <Button wide onClick={onSignIn}>
                {t("start.haveAccount")}
              </Button>
              {serverLine}
            </div>
          </div>
        </div>
      </section>
    </StartGround>
  )
}
