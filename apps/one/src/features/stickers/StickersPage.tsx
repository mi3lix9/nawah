// Settings › Stickers & emoji: my packs and the ones I added (drag to reorder), Saved stickers and the suggestions
// switch. A Group's settings show the same rows for its own packs.
import { isAddedPack, moveItem, stickerLibrary } from "@nawah/client"
import { MAX_PACKS, PACK_NAME_MAX, type StickerPack } from "@nawah/contracts"
import { useState } from "react"
import { openSheet, type Sheet, setUi, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Icon, IconButton, Input, Switch } from "../../ui/index.ts"
import { DragRow } from "../folders/parts.tsx"
import { Chevron, SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { useStickerActions } from "./actions.ts"
import { countWords, PackIcon } from "./PackPicker.tsx"

type Of<T extends Sheet["_tag"]> = Extract<Sheet, { _tag: T }>
const ROW = 60

const openPack = (p: StickerPack, groupId: string | null) =>
  openSheet(
    p.canEdit
      ? { _tag: "EditStickerPack", packId: p.id, groupId }
      : { _tag: "StickerPack", packId: p.id, sticker: null },
  )

const PackWords = ({ pack, sub }: { pack: StickerPack; sub: string }) => (
  <span className="min-w-0 flex-1">
    <span className="flex min-w-0 items-center gap-1.5">
      <span dir="auto" className="truncate font-medium">
        {pack.name}
      </span>
      {pack.stickers.some((s) => s.soundMediaId) ? (
        <Icon name="volume" size={13} className="text-[var(--muted)]" />
      ) : null}
    </span>
    <span className="block truncate text-xs text-[var(--muted)]">{sub}</span>
  </span>
)

export const StickersPage = () => {
  const { store } = useSessionState()
  const act = useStickerActions()
  const suggest = useUi((u) => u.suggestStickers)
  const lib = stickerLibrary(store)
  const room = lib.packs.length < MAX_PACKS
  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup
        title={t("stickers.packs")}
        hint={room ? t("stickers.orderHint") : t("stickers.packLimit", { max: MAX_PACKS })}
      >
        {lib.packs.map((p, i) => (
          <DragRow
            key={p.id}
            index={i}
            count={lib.packs.length}
            height={ROW}
            label={t("folders.drag", { name: p.name })}
            onMove={(to) => void act.reorderPacks(moveItem(lib.packs, i, to).map((x) => x.id))}
          >
            <button
              type="button"
              data-pack={p.name}
              onClick={() => openPack(p, null)}
              className="flex h-full min-w-0 flex-1 items-center gap-3 pe-2 text-start text-sm transition-colors outline-none hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]"
            >
              <PackIcon pack={p} />
              <PackWords
                pack={p}
                sub={
                  isAddedPack(lib, p.id)
                    ? `${t("stickers.by", { name: iso(p.owner.name) })} · ${countWords(p.stickers.length)}`
                    : `${t("stickers.mine")} · ${countWords(p.stickers.length)}`
                }
              />
              {p.canEdit ? <Chevron className="pe-1.5" /> : null}
            </button>
            {p.canEdit ? null : (
              <IconButton
                label={t("stickers.removeName", { name: p.name })}
                icon="close"
                size={16}
                className="me-1.5 shrink-0"
                onClick={() => void act.addPack(p.id, false)}
              />
            )}
          </DragRow>
        ))}
        {room ? (
          <SettingsRow
            icon="plus"
            tone="accent"
            label={t("stickers.newPack")}
            onClick={() => openSheet({ _tag: "NewStickerPack", groupId: null })}
          />
        ) : null}
      </SettingsGroup>
      <SettingsGroup label={t("stickers.savedTitle")}>
        <SettingsRow
          icon="star"
          label={t("stickers.savedTitle")}
          sub={countWords(lib.saved.length)}
          chevron="always"
          onClick={() => openSheet({ _tag: "SavedStickers" })}
        />
      </SettingsGroup>
      {lib.groupPacks.length > 0 ? (
        <SettingsGroup title={t("stickers.groupPacks")} hint={t("stickers.groupPacksHint")}>
          {lib.groupPacks.map((p) => (
            <SettingsRow
              key={p.id}
              lead={<PackIcon pack={p} />}
              label={<span dir="auto">{p.name}</span>}
              sub={`${iso(p.owner.name)} · ${countWords(p.stickers.length)}`}
              chevron="always"
              onClick={() => openPack(p, null)}
            />
          ))}
        </SettingsGroup>
      ) : null}
      <SettingsGroup title={t("stickers.options")}>
        <SettingsRow
          label={t("stickers.suggest")}
          sub={t("stickers.suggestSub")}
          trailing={
            <Switch
              label={t("stickers.suggest")}
              checked={suggest}
              onCheckedChange={(on) => setUi({ suggestStickers: on })}
            />
          }
        />
      </SettingsGroup>
    </div>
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
      className="flex flex-col gap-4 p-5"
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
      <Input
        aria-label={t("stickers.packName")}
        placeholder={t("stickers.packName")}
        maxLength={PACK_NAME_MAX}
        dir={name === "" ? undefined : "auto"}
        autoFocus
        className="h-11 text-[15px]"
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
      />
      <Button type="submit" variant="primary" className="h-10" disabled={name.trim() === "" || busy}>
        {t("stickers.create")}
      </Button>
    </form>
  )
}
