import { stickerLibrary } from "@nawah/client"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Empty, Icon, Sheet } from "../../ui/index.ts"
import { useStickerActions } from "./actions.ts"
import { StickerButton } from "./Sticker.tsx"
import { close } from "./StickerSheets.tsx"

export const SavedStickers = ({ open }: { open: boolean }) => {
  const { store } = useSessionState()
  const act = useStickerActions()
  const { saved } = stickerLibrary(store)
  return (
    <Sheet label={t("stickers.savedTitle")} title={t("stickers.savedTitle")} open={open} onCancel={close}>
      {saved.length === 0 ? (
        <Empty icon="star" title={t("stick.none")} text={t("stick.noneText")} />
      ) : (
        <div className="flex flex-col gap-2 pb-3">
          <p className="m-0 px-4 text-sub text-muted">{t("stick.savedText")}</p>
          <ul className="m-0 grid list-none grid-cols-3 gap-1 px-2 md:grid-cols-4">
            {saved.map((x) => (
              <li key={x.id} className="relative">
                <StickerButton
                  sticker={x}
                  size={84}
                  className="aspect-square w-full pt-3 pe-3"
                  onClick={() => openSheet({ _tag: "StickerPack", packId: x.packId, sticker: x })}
                />
                <button
                  type="button"
                  aria-label={t("stickers.removeName", { name: x.name })}
                  className="absolute end-0 top-0 flex h-hit w-hit items-start justify-end p-1.5 text-stage-ink"
                  onClick={() => void act.save(x, false)}
                >
                  <span className="flex h-6.5 w-6.5 items-center justify-center rounded-pill bg-[color-mix(in_srgb,var(--stage)_60%,transparent)]">
                    <Icon name="close" size={16} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  )
}
