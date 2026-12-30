// In a Chat request: where its photos, videos and files will be once I accept it. Nothing of them is loaded.
import type { Media } from "@nawah/contracts"
import { t } from "../../../i18n.ts"
import { Icon } from "../../../ui/index.ts"
import { useContentWidth } from "./room.ts"

const LOOKS = {
  image: ["image", "cover.photo"],
  video: ["play", "cover.video"],
  audio: ["file", "cover.file"],
  file: ["file", "cover.file"],
  voice: ["mic", "cover.voice"],
} as const

export const CoveredMedia = ({ items }: { items: ReadonlyArray<Media> }) => {
  const width = useContentWidth(280)
  const kind = items[0]?.kind ?? "file"
  const [icon, one] = LOOKS[kind]
  // An album has photos and videos together.
  const words = items.length === 1 ? t(one) : t(kind === "image" || kind === "video" ? "cover.photos" : "cover.files")
  return (
    <div
      data-covered=""
      className="mt-0.5 mb-1 flex flex-col items-center justify-center gap-1.5 rounded-control bg-[color-mix(in_srgb,currentColor_8%,transparent)] px-4 py-6 text-center"
      // As wide as the bubble, which its words may make wider.
      style={{ minWidth: width, alignSelf: "stretch" }}
    >
      <Icon name={icon} size={28} className="opacity-70" />
      <span className="text-sub font-semibold">{words}</span>
      <span className="text-meta opacity-80">{t("cover.accept")}</span>
    </div>
  )
}
