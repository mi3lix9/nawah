// Native: the frosted fill behind a glass capsule (the chat's top bar, the composer, the pin capsule). CSS
// `backdrop-filter` doesn't blur on Android, so tokens.css turns glass solid there; this puts a real blur (One's
// UI.Blur, a RenderEffect on Android 12+) under the capsule's content instead, tinted with the page colour so text on
// it stays readable. The web's `.glass` CSS does the same job, so GlassFill.web.tsx draws nothing.
import * as UI from "one/ui"
import { useThemeScope } from "./theme.ts"

export const GlassFill = ({ radius = 9999, strong = false }: { radius?: number; strong?: boolean }) => {
  const dark = useThemeScope().attrs["data-theme"] === "dark"
  return (
    <>
      {/* The blur is a native view: left to itself it takes every tap meant for the buttons over it. Set on the blur, not
          on a box around it: that extra layer crashes the Android emulator. */}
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
      {/* The veil: the page colour over the blur, so the doodles behind read as texture, not noise. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          borderRadius: radius,
          backgroundColor: dark ? `rgba(23,23,23,${strong ? 0.55 : 0.45})` : `rgba(255,255,255,${strong ? 0.6 : 0.5})`,
          borderWidth: 1,
          borderColor: dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
        }}
      />
    </>
  )
}
