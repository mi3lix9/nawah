// "Emoji | Stickers": the composer's panel, and a message's "More reactions". Fills its parent, a column with a height.
// On a server from before stickers it is the emoji picker alone, as folders and stories use it.
import type { Sticker } from "@nawah/contracts"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Tabs } from "../../ui/index.ts"
import { EmojiPicker } from "../conversation/composer/EmojiPicker.tsx"
import { type StickerHold, StickersTab } from "./StickersTab.tsx"

export const EmojiPanel = ({
  onEmoji,
  onSticker,
  hold,
}: {
  onEmoji: (char: string) => void
  onSticker: (sticker: Sticker) => void
  hold?: StickerHold
}) => {
  const recent = useUi((u) => u.recentEmoji)
  const picked = useUi((u) => u.panelTab)
  const { store } = useSessionState()
  const tab = store.stickers === null ? "emoji" : picked
  return (
    <>
      {store.stickers === null ? null : (
        // The editor keeps its caret.
        <div className="shrink-0 bg-[var(--bg)] p-2" onMouseDown={(e) => e.preventDefault()}>
          <Tabs
            label={t("stickers.title")}
            value={tab}
            onValueChange={(v) => setUi({ panelTab: v === "stickers" ? "stickers" : "emoji" })}
            tabs={[
              { value: "emoji", label: t("emoji") },
              { value: "stickers", label: t("stickers.tab") },
            ]}
            className="flex w-full"
          />
        </div>
      )}
      {tab === "stickers" ? (
        <StickersTab onPick={onSticker} hold={hold} />
      ) : (
        <EmojiPicker recent={recent} onPick={onEmoji} />
      )}
    </>
  )
}
