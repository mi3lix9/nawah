// Settings › Stickers & emoji: my packs and the ones I added, in the order I give them, Saved stickers and the
// suggestions switch. A Group's settings show the same rows for its own packs.
import { isAddedPack, moveItem, stickerLibrary } from "@nawah/client"
import { MAX_PACKS, PACK_NAME_MAX, type StickerPack } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { type ReactNode, useState } from "react"
import { openSheet, type Sheet, setUi, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Field, Icon, IconButton, Row, RowGroup, Section } from "../../ui/index.ts"
import { SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { Moves, Page, useOffline } from "../settings/pieces.tsx"
import { markSaved } from "../settings/save.ts"
import { useStickerActions } from "./actions.ts"
import { countWords, PackIcon } from "./PackPicker.tsx"

type Of<T extends Sheet["_tag"]> = Extract<Sheet, { _tag: T }>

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
              sub={`${isAddedPack(lib, p.id) ? t("stickers.by", { name: iso(p.owner.name) }) : t("stickers.mine")} · ${countWords(p.stickers.length)}`}
              end={
                offline ? null : (
                  <>
                    {lib.packs.length > 1 ? (
                      <Moves
                        name={p.name}
                        index={i}
                        count={lib.packs.length}
                        onMove={(to) =>
                          void act
                            .reorderPacks(moveItem(lib.packs, i, to).map((x) => x.id))
                            .then((x) => x && markSaved())
                        }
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

/** Group settings › Stickers, for members with ManageStickers. */
export const GroupStickersTab = ({ groupId }: { groupId: string }) => {
  const { store } = useSessionState()
  const packs = stickerLibrary(store).groupPacks.filter((p) => p.owner._tag === "Group" && p.owner.groupId === groupId)
  return (
    <SettingsGroup title={t("stickers.packs")} hint={t("stickers.groupHint")}>
      {packs.map((p) => (
        <SettingsRow
          key={p.id}
          lead={<PackIcon pack={p} />}
          label={<span dir="auto">{p.name}</span>}
          sub={countWords(p.stickers.length)}
          chevron="always"
          onClick={() => openPack(p, groupId)}
        />
      ))}
      <SettingsRow
        icon="plus"
        tone="accent"
        label={t("stickers.newPack")}
        onClick={() => openSheet({ _tag: "NewStickerPack", groupId })}
      />
    </SettingsGroup>
  )
}

/** New pack: only its name; the pack's page then takes files. */
export const NewStickerPackSheet = ({ s }: { s: Of<"NewStickerPack"> }) => {
  const act = useStickerActions()
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="flex flex-col gap-4 p-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim() === "" || busy) return
        setBusy(true)
        void act.createPack(name, s.groupId).then((p) => {
          setBusy(false)
          if (p) openSheet({ _tag: "EditStickerPack", packId: p.id, groupId: s.groupId })
        })
      }}
    >
      <Field
        label={t("stickers.packName")}
        maxLength={PACK_NAME_MAX}
        data-autofocus=""
        value={name}
        onChange={setName}
      />
      <Button type="submit" variant="main" wide busy={busy} disabled={name.trim() === ""}>
        {t("stickers.create")}
      </Button>
    </form>
  )
}
