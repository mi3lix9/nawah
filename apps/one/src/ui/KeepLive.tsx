import * as UI from "one/ui"

/**
 * One 3.11.1 on Android draws a scroller's content into one picture when there is no native view in it, and a screen
 * reader then finds nothing there. This is a native view of one pixel: put it inside the scroller.
 */
export const KeepLive = () =>
  process.env.ONE_PLATFORM === "android" ? (
    <UI.Blur intensity={0} style={{ position: "absolute", width: 1, height: 1, pointerEvents: "none" }} />
  ) : null
