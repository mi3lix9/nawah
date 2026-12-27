// The sticker sheets, each with its own top row and main button; SheetHost only mounts this.
import { useRef } from "react"
import { openSheet, type Sheet, useUi } from "../../app/ui.ts"
import { EditPack, NewPack } from "./PackPage.tsx"
import { PackSheet } from "./PackSheet.tsx"
import { SavedStickers } from "./SavedStickers.tsx"
import { StickerEditor } from "./StickerEditor.tsx"

const MINE = ["StickerPack", "StickerEditor", "EditStickerPack", "NewStickerPack", "SavedStickers"] as const
type Mine = Extract<Sheet, { _tag: (typeof MINE)[number] }>
export type Of<T extends Mine["_tag"]> = Extract<Mine, { _tag: T }>

export const isStickerSheet = (s: Sheet | null): s is Mine =>
  s !== null && (MINE as ReadonlyArray<string>).includes(s._tag)

export const close = () => openSheet(null)

export const StickerSheets = () => {
  const sheet = useUi((u) => u.sheet)
  // What closes keeps what it showed until it has left the screen.
  const last = useRef<Mine | null>(null)
  const open = isStickerSheet(sheet)
  if (open) last.current = sheet
  const s = last.current
  switch (s?._tag) {
    case "StickerPack":
      return <PackSheet key={`${s.packId}-${s.sticker?.id}`} s={s} open={open} />
    case "StickerEditor":
      return <StickerEditor key={s.sticker?.id ?? s.sources[0]?.key} s={s} open={open} />
    case "EditStickerPack":
      return <EditPack key={s.packId} s={s} open={open} />
    case "NewStickerPack":
      return <NewPack s={s} open={open} />
    case "SavedStickers":
      return <SavedStickers open={open} />
    default:
      return null
  }
}
