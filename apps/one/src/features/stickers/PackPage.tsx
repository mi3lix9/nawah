// A pack I can edit: its name and who can add it (saved as they change), its stickers (drag to reorder, tap to edit),
// ＋ for several files at once, Copy link and Delete. And Saved stickers, the same grid without the editing.
import { moveItem, packOf, stickerLibrary } from "@nawah/client"
import {
  MAX_PACK_STICKERS,
  PACK_NAME_MAX,
  type Sticker,
  STICKER_TYPES,
  type StickerPack,
  type StickerPackShare,
} from "@nawah/contracts"
import { Gestures, useGesture } from "one/gestures"
import { useEffect, useRef, useState } from "react"
import { dir } from "../../app/appearance.ts"
import { openSheet, type Sheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { AlertDialog, Button, cn, ContextMenu, Icon, Input, Select, useToast } from "../../ui/index.ts"
import { pickFiles } from "../conversation/attach/pick.ts"
import { useStickerActions } from "./actions.ts"
import { baseType } from "./convertShared.ts"
import { countWords } from "./PackPicker.tsx"
import { pickedSource } from "./source.ts"
import { StickerButton } from "./Sticker.tsx"

type Of<T extends Sheet["_tag"]> = Extract<Sheet, { _tag: T }>
const COLUMNS = 5
/** Between two stickers of the grid (gap-1.5). */
const GAP = 6
/** A mouse drags without asking; a finger scrolls. */
const mouse = () => process.env.ONE_PLATFORM === "web" && globalThis.matchMedia("(pointer: fine)").matches

/** A sticker that drags to another place in its grid; ← → ↑ ↓ move it too, with Alt held. */
const DragCell = ({
  sticker,
  index,
  count,
  arrange,
  onMove,
  onEdit,
  onRemove,
}: {
  sticker: Sticker
  index: number
  count: number
  /** It drags at once. With a finger that would take the page's scroll, so there it is asked for (Reorder). */
  arrange: boolean
  onMove: (to: number) => void
  onEdit: () => void
  onRemove: () => void
}) => {
  const box = useRef<{ getBoundingClientRect?: () => { width: number; height: number } } | null>(null)
  const [by, setBy] = useState<{ x: number; y: number } | null>(null)
  const dragged = useRef(false)
  const move = (columns: number, rows: number) => {
    const to = Math.max(0, Math.min(count - 1, index + (dir === "rtl" ? -columns : columns) + rows * COLUMNS))
    if (to !== index) onMove(to)
  }
  const gesture = useGesture(
    Gestures.pan({
      enabled: arrange,
      onStart: () => {
        dragged.current = true
        setBy({ x: 0, y: 0 })
      },
      onChange: (e) => setBy({ x: e.translation.x, y: e.translation.y }),
      onEnd: (e) => {
        setBy(null)
        const r = box.current?.getBoundingClientRect?.()
        if (r && r.width > 0)
          move(Math.round(e.translation.x / (r.width + GAP)), Math.round(e.translation.y / (r.height + GAP)))
        setTimeout(() => (dragged.current = false), 0)
      },
    }),
  )
  return (
    <li
      // The gesture's own ref, as it is: a new callback on each render would detach it mid-drag.
      ref={gesture}
      className={cn("relative select-none", by && "z-10")}
      style={{
        ...(arrange ? { touchAction: "none" } : {}),
        ...(by ? { transform: `translate(${by.x}px, ${by.y}px) scale(1.08)` } : {}),
      }}
      onKeyDown={(e) => {
        const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as const)[
          e.key as "ArrowLeft"
        ]
        if (!e.altKey || !step) return
        e.preventDefault()
        move(step[0], step[1])
      }}
    >
      <div
        ref={(el) => {
          box.current = el as never
        }}
        className="absolute inset-0"
      />
      <ContextMenu
        label={`:${sticker.name}:`}
        items={[
          { value: "edit", label: t("body.edit"), icon: "edit" },
          { value: "remove", label: t("stickers.removeOne"), icon: "trash", danger: true, separated: true },
        ]}
        onPick={(v) => (v === "edit" ? onEdit() : onRemove())}
      >
        <StickerButton
          sticker={sticker}
          size={60}
          label={t("stickers.editName", { name: sticker.name })}
          className="aspect-square w-full"
          onClick={() => !dragged.current && onEdit()}
        >
          {sticker.soundMediaId ? (
            <span className="absolute end-0.5 bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/55 text-white">
              <Icon name="volume" size={10} />
            </span>
          ) : null}
        </StickerButton>
      </ContextMenu>
    </li>
  )
}

export const EditStickerPackSheet = ({ s }: { s: Of<"EditStickerPack"> }) => {
  const { store } = useSessionState()
  const pack = packOf(stickerLibrary(store), s.packId)
  // Deleted on another device, or no longer mine to edit.
  if (!pack?.canEdit) return <p className="p-6 text-center text-sm text-[var(--muted)]">{t("stickers.gone")}</p>
  return <PackPage pack={pack} groupId={s.groupId} />
}

const PackPage = ({ pack, groupId }: { pack: StickerPack; groupId: string | null }) => {
  const act = useStickerActions()
  const toast = useToast()
  const [name, setName] = useState(pack.name)
  const [confirm, setConfirm] = useState(false)
  const [byMouse] = useState(mouse)
  const [arranging, setArranging] = useState(false)
  const latest = useRef({ name, pack })
  latest.current = { name, pack }
  const saveName = () => {
    const now = latest.current
    const next = now.name.trim()
    if (next !== "" && next !== now.pack.name) void act.updatePack(now.pack, { name: next })
  }
  // Closed with the field still focused: its change is saved too.
  const flush = useRef(saveName)
  flush.current = saveName
  useEffect(() => () => flush.current(), [])
  const room = MAX_PACK_STICKERS - pack.stickers.length
  const addFiles = () =>
    // All of them: what isn't a sticker is left out before the pack's room is counted.
    void pickFiles("file", Infinity).then(
      (files) => {
        const usable = files.filter((f) => STICKER_TYPES[baseType(f.type)] !== undefined)
        if (usable.length < files.length) toast(t("stickers.badType"))
        if (usable.length > room) toast(t("stickers.noRoom", { max: MAX_PACK_STICKERS }))
        if (usable.length > 0)
          openSheet({
            _tag: "StickerEditor",
            sources: usable.slice(0, room).map(pickedSource),
            sticker: null,
            packId: pack.id,
            groupId,
          })
      },
      (e: Error) => toast(e.message),
    )
  const close = () => openSheet(groupId ? { _tag: "GroupSettings", groupId, tab: "stickers" } : null)
  return (
    <div data-pack-page="" className="flex flex-col gap-5 p-5">
      <div className="grid gap-3 md:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("stickers.packName")}
          <Input
            dir="auto"
            maxLength={PACK_NAME_MAX}
            className="h-9 font-normal"
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === "Enter" && saveName()}
          />
        </label>
        <Select
          label={t("stickers.whoAdds")}
          value={pack.share}
          options={[
            { value: "private", label: t(groupId ? "stickers.shareGroup" : "stickers.shareMe") },
            { value: "link", label: t("stickers.shareLink") },
          ]}
          onPick={(v) => void act.updatePack(pack, { share: v as StickerPackShare })}
        />
      </div>
      <section className="flex flex-col gap-2">
        <div className="flex min-h-8 items-center gap-2 text-[13px] text-[var(--muted)]">
          <span className="flex-1">
            {t("stickers.ofMax", { count: pack.stickers.length, max: MAX_PACK_STICKERS })}
            {pack.stickers.length > 1 && (byMouse || arranging) ? ` · ${t("stickers.dragHint")}` : ""}
          </span>
          {pack.stickers.length > 1 && !byMouse ? (
            <Button
              variant="ghost"
              className="h-8 px-2"
              aria-pressed={arranging}
              onClick={() => setArranging(!arranging)}
            >
              {t(arranging ? "stickers.done" : "stickers.reorder")}
            </Button>
          ) : null}
        </div>
        <ul className="grid grid-cols-5 gap-1.5">
          {pack.stickers.map((x, i) => (
            <DragCell
              key={x.id}
              sticker={x}
              index={i}
              count={pack.stickers.length}
              arrange={byMouse || arranging}
              onMove={(to) => void act.reorder(pack, moveItem(pack.stickers, i, to))}
              onEdit={() => openSheet({ _tag: "StickerEditor", sources: [], sticker: x, packId: pack.id, groupId })}
              onRemove={() => void act.remove(x.id)}
            />
          ))}
          {room > 0 ? (
            <li>
              <button
                type="button"
                aria-label={t("stickers.addFiles")}
                className="flex aspect-square w-full items-center justify-center rounded-xl border border-dashed border-[var(--rule-strong)] text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--accent)]"
                onClick={addFiles}
              >
                <Icon name="plus" size={22} />
              </button>
            </li>
          ) : null}
        </ul>
        <p className="text-xs text-[var(--muted)]">{t("stickers.filesHint")}</p>
      </section>
      <div className="flex flex-col gap-2 [&_button]:h-10 max-md:[&_button]:h-11">
        {pack.share === "link" ? (
          <Button onClick={() => void act.copyLink(pack.id)}>
            <Icon name="link" size={16} />
            {t("stickers.copyLink")}
          </Button>
        ) : null}
        <Button variant="danger" onClick={() => setConfirm(true)}>
          <Icon name="trash" size={16} />
          {t("stickers.deletePack")}
        </Button>
      </div>
      <AlertDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t("stickers.deleteName", { name: pack.name })}
        description={t("stickers.deleteBody")}
        confirmLabel={t("stickers.deletePack")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={() => void act.deletePack(pack.id).then(close)}
      />
    </div>
  )
}

export const SavedStickersSheet = () => {
  const { store } = useSessionState()
  const act = useStickerActions()
  const { saved } = stickerLibrary(store)
  if (saved.length === 0)
    return <p className="p-8 text-center text-sm text-[var(--muted)]">{t("stickers.savedEmpty")}</p>
  return (
    <div className="flex flex-col gap-3 p-5">
      <p className="text-[13px] text-[var(--muted)]">{countWords(saved.length)}</p>
      <ul className="grid grid-cols-5 gap-1.5">
        {saved.map((x) => (
          <li key={x.id} className="relative">
            <StickerButton
              sticker={x}
              size={60}
              className="aspect-square w-full"
              onClick={() => openSheet({ _tag: "StickerPack", packId: x.packId, sticker: x })}
            />
            <button
              type="button"
              aria-label={t("stickers.removeName", { name: x.name })}
              className="absolute end-0 top-0 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--ink-2)] shadow-xs hover:text-[var(--danger)]"
              onClick={() => void act.save(x, false)}
            >
              <Icon name="close" size={12} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
