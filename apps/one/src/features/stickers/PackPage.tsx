// A pack I can edit: its stickers (a tap changes one), ＋ for one or several files, their order, its name and who can add
// it, its link, and Delete. And a new pack.
import { moveItem, packOf, stickerLibrary } from "@nawah/client"
import {
  MAX_PACK_STICKERS,
  PACK_NAME_MAX,
  STICKER_TYPES,
  type StickerPack,
  type StickerPackShare,
} from "@nawah/contracts"
import { useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Confirm, Field, IconButton, Row, RowGroup, Segmented, Sheet, useToast } from "../../ui/index.ts"
import { pickFiles } from "../conversation/attach/pick.ts"
import { useStickerActions } from "./actions.ts"
import { baseType } from "./convertShared.ts"
import { MakeTile, StickerGrid } from "./Grid.tsx"
import { countWords } from "./PackPicker.tsx"
import { pickedSource } from "./source.ts"
import { StickerPicture } from "./Sticker.tsx"
import { close, type Of } from "./StickerSheets.tsx"

/** Opened from a Group's settings, it goes back there. */
const leave = (groupId: string | null) =>
  openSheet(groupId ? { _tag: "GroupSettings", groupId, tab: "stickers" } : null)

const shareWords = (share: StickerPackShare, groupId: string | null) =>
  t(share === "link" ? "stickers.shareLink" : groupId ? "stickers.shareGroup" : "stickers.shareMe")

export const EditPack = ({ s, open }: { s: Of<"EditStickerPack">; open: boolean }) => {
  const { store } = useSessionState()
  const pack = packOf(stickerLibrary(store), s.packId)
  // Deleted on another device, or no longer mine to edit.
  if (!pack?.canEdit)
    return (
      <Sheet label={t("stickers.pack")} title={t("stickers.pack")} open={open} onCancel={close}>
        <p className="m-0 px-6 pt-2 pb-6 text-center text-muted">{t("stickers.gone")}</p>
      </Sheet>
    )
  return <PackPage pack={pack} groupId={s.groupId} open={open} />
}

const PackPage = ({ pack, groupId, open }: { pack: StickerPack; groupId: string | null; open: boolean }) => {
  const act = useStickerActions()
  const toast = useToast()
  const [step, setStep] = useState<"pack" | "order" | "name">("pack")
  const [asking, setAsking] = useState(false)
  const room = MAX_PACK_STICKERS - pack.stickers.length
  const addFiles = (limit: number) =>
    // All of them: what isn't a sticker is left out before the pack's room is counted.
    void pickFiles("file", Infinity).then(
      (files) => {
        const usable = files.filter((f) => STICKER_TYPES[baseType(f.type)] !== undefined)
        if (usable.length < files.length) toast(t("stickers.badType"))
        if (usable.length > room) toast(t("stickers.noRoom", { max: MAX_PACK_STICKERS }))
        if (usable.length > 0)
          openSheet({
            _tag: "StickerEditor",
            sources: usable.slice(0, Math.min(room, limit)).map(pickedSource),
            sticker: null,
            packId: pack.id,
            groupId,
          })
      },
      (e: Error) => toast(e.message || t("common.error")),
    )
  const count = countWords(pack.stickers.length)

  if (step === "order")
    return (
      <Sheet
        label={t("stick.order")}
        title={t("stick.order")}
        open={open}
        onCancel={close}
        onBack={() => setStep("pack")}
        sizeKey="order"
        foot={
          <Button variant="main" wide onClick={() => setStep("pack")}>
            {t("stick.done")}
          </Button>
        }
      >
        <ol className="m-0 flex list-none flex-col divide-y divide-glass-border px-3">
          {pack.stickers.map((x, i) => (
            <li key={x.id} className="flex min-h-15 items-center gap-3 ps-2">
              <StickerPicture sticker={x} size={48} />
              <span className="min-w-0 flex-1 truncate">
                <bdi dir="ltr">:{x.name}:</bdi>
              </span>
              <IconButton
                label={t("stick.earlier", { name: x.name })}
                icon="arrowUp"
                disabled={i === 0}
                onClick={() => void act.reorder(pack, moveItem(pack.stickers, i, i - 1))}
              />
              <IconButton
                label={t("stick.later", { name: x.name })}
                icon="arrowDown"
                disabled={i === pack.stickers.length - 1}
                onClick={() => void act.reorder(pack, moveItem(pack.stickers, i, i + 1))}
              />
            </li>
          ))}
        </ol>
      </Sheet>
    )
  if (step === "name")
    return (
      <NameSheet
        title={t("stick.nameAndWho")}
        open={open}
        groupId={groupId}
        name={pack.name}
        share={pack.share}
        action={t("common.save")}
        onBack={() => setStep("pack")}
        onSave={(name, share) => act.updatePack(pack, { name, share }).then(() => setStep("pack"))}
      />
    )
  return (
    <>
      <Sheet
        label={pack.name}
        title={<bdi>{pack.name}</bdi>}
        open={open}
        onCancel={close}
        sizeKey="pack"
        {...(groupId ? { onBack: () => leave(groupId) } : {})}
      >
        <div data-pack-page="" className="flex flex-col gap-2 pb-3">
          <p className="m-0 px-4 text-sub text-muted">
            {pack.owner._tag === "Group"
              ? t("stick.ofGroup", { name: iso(pack.owner.name), count })
              : t("stick.yours", { count })}
          </p>
          <StickerGrid
            stickers={pack.stickers}
            label={(x) => t("stickers.editName", { name: x.name })}
            onPick={(x) => openSheet({ _tag: "StickerEditor", sources: [], sticker: x, packId: pack.id, groupId })}
            lead={room > 0 ? <MakeTile onClick={() => addFiles(1)} /> : null}
          />
          <div className="px-2 pt-1">
            <RowGroup className="bg-field">
              {room > 0 ? (
                <Row
                  icon="image"
                  label={t("stick.manyFiles")}
                  sub={t("stickers.filesHint")}
                  onClick={() => addFiles(Infinity)}
                />
              ) : null}
              {pack.stickers.length > 1 ? (
                <Row icon="grip" label={t("stick.order")} onClick={() => setStep("order")} />
              ) : null}
              <Row
                icon="edit"
                label={t("stick.nameAndWho")}
                value={shareWords(pack.share, groupId)}
                onClick={() => setStep("name")}
              />
              {pack.share === "link" ? (
                <Row icon="link" flat label={t("stickers.copyLink")} onClick={() => void act.copyLink(pack.id)} />
              ) : null}
              <Row icon="trash" tone="danger" label={t("stick.delete")} onClick={() => setAsking(true)} />
            </RowGroup>
          </div>
        </div>
      </Sheet>
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("stickers.deleteName", { name: pack.name })}
        text={t("stick.deleteText")}
        action={t("stick.delete")}
        onConfirm={() => void act.deletePack(pack.id).then(() => leave(groupId))}
      />
    </>
  )
}

const NameSheet = ({
  title,
  open,
  groupId,
  name: first,
  share: was,
  action,
  onBack,
  onSave,
}: {
  title: string
  open: boolean
  groupId: string | null
  name: string
  share: StickerPackShare
  action: string
  onBack?: () => void
  onSave: (name: string, share: StickerPackShare) => Promise<unknown>
}) => {
  const [name, setName] = useState(first)
  const [share, setShare] = useState(was)
  const [busy, setBusy] = useState(false)
  const save = () => {
    if (name.trim() === "" || busy) return
    setBusy(true)
    void onSave(name.trim(), share).finally(() => setBusy(false))
  }
  return (
    <Sheet
      label={title}
      title={title}
      open={open}
      onCancel={close}
      sizeKey="name"
      {...(onBack ? { onBack } : {})}
      foot={
        <Button variant="main" wide busy={busy} disabled={name.trim() === ""} onClick={save}>
          {action}
        </Button>
      }
    >
      <div className="flex flex-col gap-4 px-4 pb-2">
        <Field
          label={t("stickers.packName")}
          maxLength={PACK_NAME_MAX}
          data-autofocus=""
          value={name}
          onChange={setName}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            e.preventDefault()
            save()
          }}
        />
        <div className="flex flex-col gap-1.5">
          <span aria-hidden="true" className="px-1 text-sub font-semibold">
            {t("stickers.whoAdds")}
          </span>
          <Segmented
            label={t("stickers.whoAdds")}
            value={share}
            onPick={setShare}
            options={[
              { value: "private", label: shareWords("private", groupId) },
              { value: "link", label: shareWords("link", groupId) },
            ]}
          />
        </div>
      </div>
    </Sheet>
  )
}

export const NewPack = ({ s, open }: { s: Of<"NewStickerPack">; open: boolean }) => {
  const act = useStickerActions()
  return (
    <NameSheet
      title={t("stick.newPack")}
      open={open}
      groupId={s.groupId}
      name=""
      share="private"
      action={t("stickers.create")}
      {...(s.groupId ? { onBack: () => leave(s.groupId) } : {})}
      onSave={async (name, share) => {
        const p = await act.createPack(name, s.groupId)
        if (!p) return
        if (share !== "private") await act.updatePack(p, { share })
        openSheet({ _tag: "EditStickerPack", packId: p.id, groupId: s.groupId })
      }}
    />
  )
}
