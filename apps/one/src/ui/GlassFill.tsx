// Native: the frosted fill behind a glass capsule (the chat's top bar, the composer, the pin capsule). CSS
// `backdrop-filter` doesn't blur on Android, so tokens.css turns glass solid there; this puts a real blur (One's
// UI.Blur, a RenderEffect on Android 12+) under the capsule's content instead, tinted with the page colour so text on
// it stays readable. The web's `.glass` CSS does the same job, so GlassFill.web.tsx draws nothing.
import * as UI from "one/ui"
import { useThemeScope } from "./theme.ts"

interface Fill {
  radius?: number
  strong?: boolean
  /** A small line among the messages, with only the wallpaper behind it: a veil that keeps its words at 4.5:1 over
   *  any photo, and no blur. Android goes through all
   *  that lies behind a blur, and through the blurs in that too: with one in every day and notice a frame took 130 ms and
   *  not 50, and with a Thread beside the Room a second. */
  line?: boolean
}

export const GlassFill = ({ radius = 9999, strong = false, line = false }: Fill) => {
  const dark = useThemeScope().attrs["data-theme"] === "dark"
  return (
    <>
      {/* The blur is a native view: left to itself it takes every tap meant for the buttons over it. Set on the blur, not
          on a box around it: that extra layer crashes the Android emulator. */}
      {line ? null : (
        <UI.Blur
          intensity={strong ? 70 : 55}
          tint={dark ? "systemChromeMaterialDark" : "systemChromeMaterialLight"}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            borderRadius: radius,
            overflow: "hidden",
            pointerEvents: "none",
          }}
        />
      )}
      {/* The veil: the page colour over the blur, so the doodles behind read as texture, not noise. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          borderRadius: radius,
          backgroundColor: `color-mix(in srgb, var(--surface) ${line ? 90 : strong ? 60 : 50}%, transparent)`,
          borderWidth: 1,
          borderColor: "var(--glass-border)",
        }}
      />
    </>
  )
}
