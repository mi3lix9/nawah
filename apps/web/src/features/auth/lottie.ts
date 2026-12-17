// The onboarding's Lottie player (dotlottie-web). Its code and WASM load on first use, from this app, never a CDN.
// Not in the package's exports, so imported by path; Vite copies it into the build.
import wasmUrl from "../../../node_modules/@lottiefiles/dotlottie-web/dist/dotlottie-player.wasm?url"
import { Effect, Schema, Stream } from "effect"
import { Mount } from "effect/ui"

type Player = typeof import("@lottiefiles/dotlottie-web").DotLottie

let player: Promise<Player> | undefined
const loadPlayer = () =>
  (player ??= import("@lottiefiles/dotlottie-web").then(({ DotLottie }) => {
    DotLottie.setWasmUrl(wasmUrl)
    return DotLottie
  }))

/**
 * Plays a `.lottie` on its canvas while `playing`; `still` shows its last frame instead. One player per canvas, for
 * as long as the canvas lives; a new `src` loads into it. Reports nothing to the Model.
 */
export const PlayLottie = Mount.makeStream(
  "PlayLottie",
  { args: { src: Schema.String, loop: Schema.Boolean, playing: Schema.Boolean, still: Schema.Boolean } },
  (node: HTMLCanvasElement, args, changes) =>
    Stream.callback<never>(
      Effect.fnUntraced(function* () {
        const DotLottie = yield* Effect.promise(loadPlayer)
        const lottie = yield* Effect.acquireRelease(
          Effect.sync(
            () =>
              new DotLottie({
                canvas: node,
                src: args.src,
                loop: args.loop,
                // Drawn even when the browser reports the canvas off-screen (it does while it fades in).
                renderConfig: { autoResize: true, freezeOnOffscreen: false },
              }),
          ),
          (lottie) => Effect.sync(() => lottie.destroy()),
        )
        let now = args
        const last = () => lottie.setFrame(Math.max(0, lottie.totalFrames - 1))
        const apply = () => {
          if (!lottie.isLoaded) return
          if (now.still) last()
          else if (now.playing) lottie.play()
          else lottie.pause()
        }
        // Loaded while paused: the last frame, as a first frame can be empty (one that fades in).
        lottie.addEventListener("load", () => {
          if (!now.playing) last()
          apply()
        })
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            const moved = next.src !== now.src
            now = next
            // A new animation on the same canvas: `apply` runs again once it has loaded.
            if (moved) lottie.load({ src: next.src, loop: next.loop })
            else apply()
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)
