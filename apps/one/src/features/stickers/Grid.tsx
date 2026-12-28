import type { Sticker } from "@nawah/contracts"
import type { ReactNode } from "react"
import { t } from "../../i18n.ts"
import { cn, Icon, press } from "../../ui/index.ts"
import { StickerButton } from "./Sticker.tsx"
import { SoundDot } from "./StickersTab.tsx"

/** Stickers four or more to a row, `lead` before them. */
export const StickerGrid = ({
  stickers,
  onPick,
  lead,
  label,
}: {
  stickers: ReadonlyArray<Sticker>
  onPick: (sticker: Sticker) => void
  lead?: ReactNode
  label?: (sticker: Sticker) => string
}) => (
  <div className="grid grid-cols-4 gap-1 px-2 md:grid-cols-5">
    {lead}
    {stickers.map((x) => (
      <StickerButton
        key={x.id}
        sticker={x}
        size={66}
        className="aspect-square w-full"
        {...(label ? { label: label(x) } : {})}
        onClick={() => onPick(x)}
      >
        {x.soundMediaId ? <SoundDot /> : null}
      </StickerButton>
    ))}
  </div>
)

export const MakeTile = ({ onClick }: { onClick: () => void }) => (
  <button
    type="button"
    className={cn(
      "flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-control border-2 border-dashed border-rule-strong p-1 text-center text-label font-semibold text-accent-text",
      press,
    )}
    onClick={onClick}
  >
    <Icon name="plus" size={20} />
    {t("stick.make")}
  </button>
)
