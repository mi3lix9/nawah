// A whole black screen over the app: a photo, a Story, making one. The focus goes in, stays, and comes back.
import { useValue, Values } from "one/values"
import * as UI from "one/ui"
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react"
import { fadeMs } from "@nawah/ui/tokens"
import { cn, IconButton, Layer, useDismiss } from "../../ui/index.ts"
import { enter, focused } from "../../ui/behind"
import { KeyboardRoom } from "../../ui/KeyboardRoom.tsx"
import { SCREEN } from "../../ui/LayerBox.tsx"
import { word } from "../../ui/words.ts"

export const Stage = ({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) => {
  const box = useRef<HTMLDivElement | null>(null)
  const had = useRef<unknown>(undefined)
  if (had.current === undefined) had.current = focused()
  const alpha = useValue(0)
  useDismiss(onClose)
  useLayoutEffect(() => enter(box.current, null, had.current), [])
  useEffect(() => void alpha.setSource(Values.timing(1, { duration: fadeMs })), [alpha])
  return (
    <Layer>
      <UI.Focus.Scope contain restore={process.env.ONE_PLATFORM !== "web"} className="contents">
        <div
          ref={(el: HTMLDivElement | null) => void (box.current = el)}
          role="dialog"
          aria-modal
          aria-label={label}
          tabIndex={-1}
          data-stage=""
          motion={{ opacity: alpha }}
          className={cn(
            "bg-stage text-stage-ink [&_:focus-visible]:outline-stage-ink flex flex-col outline-none",
            SCREEN,
          )}
          style={{
            paddingTop: "env(safe-area-inset-top)",
            paddingRight: "env(safe-area-inset-right)",
            paddingBottom: "env(safe-area-inset-bottom)",
            paddingLeft: "env(safe-area-inset-left)",
          }}
        >
          {children}
          <KeyboardRoom of={box} />
        </div>
      </UI.Focus.Scope>
    </Layer>
  )
}

/** Under words over a picture, whatever is on it. */
export const SHADE = "from-[color-mix(in_srgb,var(--stage)_73%,transparent)] to-transparent"

/** Its title and Close, over the picture. */
export const StageBar = ({ title, onClose }: { title: string; onClose: () => void }) => (
  <div className={cn("absolute inset-x-0 top-0 flex items-center gap-1 bg-linear-to-b p-2 ps-4 pb-8", SHADE)}>
    <b dir="auto" className="min-w-0 flex-1 truncate text-name font-semibold">
      {title}
    </b>
    <IconButton label={word("close")} icon="close" className={onStage} onClick={onClose} />
  </div>
)

/** An icon button on it. */
export const onStage = "text-stage-ink hover:bg-[color-mix(in_srgb,var(--stage-ink)_16%,transparent)]"
