// The Lottie player (dotlottie-web) for animated stickers. Its code and WASM load on first use, from this app, never a
// CDN. The WASM isn't in the package's exports, so it is imported by path.
import wasmUrl from "../../../node_modules/@lottiefiles/dotlottie-web/dist/dotlottie-player.wasm?url"

let player: Promise<typeof import("@lottiefiles/dotlottie-web").DotLottie> | undefined
/** The player's class, its code and WASM loaded once. */
export const loadPlayer = () =>
  (player ??= import("@lottiefiles/dotlottie-web").then(({ DotLottie }) => {
    DotLottie.setWasmUrl(wasmUrl)
    return DotLottie
  }))
