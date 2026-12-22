import { useParams } from "one"
import { StickerPackRoute } from "../../src/features/stickers/PackSheet.tsx"

// A sticker pack's link: its sheet, with Add pack.
export default function StickerPackLink() {
  return <StickerPackRoute packId={useParams<{ packId: string }>().packId ?? ""} />
}
