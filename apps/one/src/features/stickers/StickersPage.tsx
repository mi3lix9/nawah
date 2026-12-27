// Settings › Stickers & emoji: my packs and the ones I added, in the order I give them, Saved stickers and the
// suggestions switch. A Group's settings show the same rows for its own packs.
import { isAddedPack, stickerLibrary } from "@nawah/client"
import { MAX_PACKS, type StickerPack } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import type { ReactNode } from "react"
import { useLayout } from "../../app/layout.ts"
import { openSheet, setUi, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Icon, IconButton, Row, RowGroup, Section } from "../../ui/index.ts"
import { Moves, Page, useOffline } from "../settings/pieces.tsx"
import { markSaved } from "../settings/save.ts"
import { useStickerActions } from "./actions.ts"
import { countWords, PackIcon } from "./PackPicker.tsx"

const openPack = (p: StickerPack, groupId: string | null) =>
  openSheet(
    p.canEdit
      ? { _tag: "EditStickerPack", packId: p.id, groupId }
      : { _tag: "StickerPack", packId: p.id, sticker: null },
  )

const PackRow = ({ pack, sub, end }: { pack: StickerPack; sub: string; end?: ReactNode }) => (
  <Row
    lead={<PackIcon pack={pack} />}
    label={
      <span data-pack={pack.name}>
        <bdi>{pack.name}</bdi>
        {pack.stickers.some((s) => s.soundMediaId) ? (
          <Icon name="volume" size={14} className="ms-1.5 inline-block text-muted" />
        ) : null}
      </span>
    }
    sub={sub}
    flat
    onClick={() => openPack(pack, null)}
    end={end}
  />
)

export const StickersPage = () => {
  const { store } = useSessionState()
  const act = useStickerActions()
  const offline = useOffline()
  /** Beside three buttons there is no room for whose it is; its page says it. */
  const narrow = useLayout().width < 360
  const suggest = useUi((u) => u.suggestStickers)
  const lib = stickerLibrary(store)
  const room = lib.packs.length < MAX_PACKS
  return (
    <Page title={t("set.stickers")} root>
      <Section
        title={t("stickers.myPacks")}
        hint={room ? t("stickers.orderHint") : t("stickers.packLimit", { max: MAX_PACKS })}
      >
        <RowGroup>
          {lib.packs.map((p, i) => (
            <PackRow
              key={p.id}
              pack={p}
              sub={[
                isAddedPack(lib, p.id)
                  ? narrow
                    ? null
                    : t("stickers.by", { name: iso(p.owner.name) })
                  : t("stickers.mine"),
                countWords(p.stickers.length),
              ]
                .filter(Boolean)
                .join(" · ")}
              end={
                offline ? null : (
                  <>
                    {lib.packs.length > 1 ? (
                      <Moves
                        name={p.name}
                        index={i}
                        count={lib.packs.length}
                        onMove={(to) => void act.movePack(p.id, to).then((x) => x && markSaved())}
                      />
                    ) : null}
                    {p.canEdit ? null : (
                      <IconButton
                        label={t("stickers.removeName", { name: p.name })}
                        icon="close"
                        onClick={() => void act.addPack(p.id, false)}
                      />
                    )}
                  </>
                )
              }
            />
          ))}
          {room ? (
            <Row
              icon="plus"
              tone="accent"
              label={t("stickers.newPack")}
              disabled={offline}
              onClick={() => openSheet({ _tag: "NewStickerPack", groupId: null })}
            />
          ) : null}
        </RowGroup>
      </Section>
      {lib.groupPacks.length > 0 ? (
        <Section title={t("stickers.groupPacks")} hint={t("stickers.groupPacksHint")}>
          <RowGroup>
            {lib.groupPacks.map((p) => (
              <PackRow key={p.id} pack={p} sub={`${iso(p.owner.name)} · ${countWords(p.stickers.length)}`} />
            ))}
          </RowGroup>
        </Section>
      ) : null}
      <RowGroup>
        <Row
          icon="star"
          label={t("stickers.savedTitle")}
          value={formatNumber(lib.saved.length)}
          onClick={() => openSheet({ _tag: "SavedStickers" })}
        />
        <Row
          icon="smile"
          label={t("stickers.suggest")}
          sub={t("stickers.suggestSub")}
          on={suggest}
          onToggle={(on) => {
            setUi({ suggestStickers: on })
            markSaved()
          }}
        />
      </RowGroup>
    </Page>
  )
}
