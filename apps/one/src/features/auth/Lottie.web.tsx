// The onboarding's Lottie player (dotlottie-web, as apps/web/src/features/auth/lottie.ts). Its code and WASM load
// on first use, from this app, never a CDN. The WASM isn't in the package's exports, so it is imported by path.
import wasmUrl from "../../../node_modules/@lottiefiles/dotlottie-web/dist/dotlottie-player.wasm?url"
import { useEffect, useRef } from "react"

type DotLottie = import("@lottiefiles/dotlottie-web").DotLottie

let player: Promise<typeof import("@lottiefiles/dotlottie-web").DotLottie> | undefined
/** The player's class, its code and WASM loaded once; Lottie stickers use it too. */
export const loadPlayer = () =>
  (player ??= import("@lottiefiles/dotlottie-web").then(({ DotLottie }) => {
    DotLottie.setWasmUrl(wasmUrl)
    return DotLottie
  }))

export interface LottieProps {
  /** A file in public/onboarding, without `.lottie`. */
  readonly name: string
  readonly loop: boolean
  readonly playing: boolean
  /** Shows the last frame instead (reduced motion). */
  readonly still: boolean
  readonly className?: string
}

/** Plays `/onboarding/<name>.lottie` on a canvas. One player per canvas; a new `name` loads into it. */
export function Lottie({ name, loop, playing, still, className }: LottieProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const lottie = useRef<DotLottie | null>(null)
  const now = useRef({ playing, still })
  now.current = { playing, still }

  const apply = () => {
    const l = lottie.current
    if (!l?.isLoaded) return
    if (now.current.still) l.setFrame(Math.max(0, l.totalFrames - 1))
    else if (now.current.playing) l.play()
    else l.pause()
  }

  useEffect(() => {
    let live = true
    void loadPlayer().then((DotLottie) => {
      if (!live || !canvas.current) return
      const l = new DotLottie({
        canvas: canvas.current,
        src: `/onboarding/${name}.lottie`,
        loop,
        // Drawn even when the browser reports the canvas off-screen (it does while it fades in).
        renderConfig: { autoResize: true, freezeOnOffscreen: false },
      })
      // Loaded while paused: the last frame, as a first frame can be empty (one that fades in).
      l.addEventListener("load", () => {
        if (!now.current.playing) l.setFrame(Math.max(0, l.totalFrames - 1))
        apply()
      })
      lottie.current = l
    })
    return () => {
      live = false
      lottie.current?.destroy()
      lottie.current = null
    }
    // One player per canvas; `name` changes load into it below.
  }, [])

  const loaded = useRef(name)
  useEffect(() => {
    if (loaded.current === name) return apply()
    loaded.current = name
    lottie.current?.load({ src: `/onboarding/${name}.lottie`, loop })
  })

  return <canvas ref={canvas} aria-hidden="true" data-lottie={name} className={className} />
}
