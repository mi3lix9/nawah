// "Emoji | Stickers": the composer's panel, and a message's "More reactions". Fills its parent, a column with a height.
// On a server from before stickers it is the emoji picker alone, as folders and stories use it.
import type { Sticker } from "@nawah/contracts"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Segmented } from "../../ui/index.ts"
import { EmojiPicker } from "../conversation/composer/EmojiPicker.tsx"
import { StickersTab } from "./StickersTab.tsx"

export const EmojiPanel = ({
  onEmoji,
  onSticker,
  onInText,
}: {
  onEmoji: (char: string) => void
  onSticker: (sticker: Sticker) => void
  /** The composer's: a sticker can go in the text instead, and new ones are made here. */
  onInText?: (sticker: Sticker) => void
}) => {
  const recent = useUi((u) => u.recentEmoji)
  const picked = useUi((u) => u.panelTab)
  const { store } = useSessionState()
  const tab = store.stickers === null ? "emoji" : picked
  return (
    <>
      {store.stickers === null ? null : (
        <div className="shrink-0 px-2 pt-2 short:pt-1">
          <Segmented
            tabs
            label={t("write.panel")}
            value={tab}
            onPick={(panelTab) => setUi({ panelTab })}
            options={[
              { value: "emoji", label: t("emoji") },
              { value: "stickers", label: t("stickers.tab") },
            ]}
          />
        </div>
      )}
      <div
        {...(store.stickers === null
          ? {}
          : { role: "tabpanel", "aria-label": t(tab === "emoji" ? "emoji" : "stickers.tab") })}
        className="flex min-h-0 flex-1 flex-col"
      >
        {tab === "stickers" ? (
          <StickersTab onPick={onSticker} onInText={onInText} />
        ) : (
          <EmojiPicker recent={recent} onPick={onEmoji} />
        )}
      </div>
    </>
  )
}
