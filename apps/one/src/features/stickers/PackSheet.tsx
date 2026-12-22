// A sticker's pack, opened by tapping a sticker or a pack link: the sticker, its pack, and what to do with either. Of
// someone else's private pack only the tapped sticker shows, to save or copy. Also the pack link's card in a chat, and
// the link's own route.
import { isAddedPack, isSavedSticker, packOf, stickerLibrary } from "@nawah/client"
import type { Sticker, StickerPack } from "@nawah/contracts"
import { type ReactNode, useEffect, useState } from "react"
import { goHome } from "../../app/nav.ts"
import { openSheet, type Sheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Icon } from "../../ui/index.ts"
import { useStickerActions } from "./actions.ts"
import { countWords, PackPicker } from "./PackPicker.tsx"
import { StickerButton, StickerPicture } from "./Sticker.tsx"

type Of<T extends Sheet["_tag"]> = Extract<Sheet, { _tag: T }>
const close = () => openSheet(null)

/** The pack: from my library at once, else asked for. "private" and "gone" when I can't have it. */
const usePack = (packId: string): StickerPack | "private" | "gone" | null => {
  const session = useSession()
  const known = packOf(stickerLibrary(useSessionState().store), packId)
  const [got, setGot] = useState<StickerPack | "private" | "gone" | null>(null)
  useEffect(() => {
    if (known) return
    let live = true
    session.call("stickers.pack", { id: packId as never }).then(
      (p) => live && setGot(p),
      (e: Error & { _tag?: string }) => live && setGot(e._tag === "Forbidden" ? "private" : "gone"),
    )
    return () => {
      live = false
    }
  }, [session, packId, known === undefined])
  return known ?? got
}

export const StickerPackSheet = ({ s }: { s: Of<"StickerPack"> }) => {
  const { store } = useSessionState()
  const act = useStickerActions()
  const pack = usePack(s.packId)
  const lib = stickerLibrary(store)
  const [sticker, setSticker] = useState<Sticker | null>(s.sticker)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const run = (p: Promise<unknown>, done?: () => void) => {
    setBusy(true)
    void p.then((ok) => {
      setBusy(false)
      if (ok) done?.()
    })
  }

  if (picking && sticker)
    return (
      <div className="flex flex-col gap-3 p-5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={t("common.back")}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--ink-2)] hover:bg-[var(--hover)]"
            onClick={() => setPicking(false)}
          >
            <Icon name="back" size={20} className="rtl:-scale-x-100" />
          </button>
          <StickerPicture sticker={sticker} size={32} />
          <h3 className="min-w-0 flex-1 truncate text-base font-semibold">{t("stickers.addTo")}</h3>
        </div>
        <PackPicker adding={sticker} busy={busy} onAdd={(ids) => run(act.copy(sticker, ids), close)} />
      </div>
    )

  const open = pack !== null && typeof pack !== "string" ? pack : null
  const added = isAddedPack(lib, s.packId)
  const saved = sticker !== null && isSavedSticker(lib, sticker.id)
  return (
    <div data-pack-sheet="" className="flex flex-col gap-4 p-5">
      {sticker ? (
        <div className="flex justify-center">
          <StickerPicture key={sticker.id} sticker={sticker} size={144} loop />
        </div>
      ) : null}
      {pack === null ? (
        <p role="status" className="py-2 text-center text-sm text-[var(--muted)]">
          {t("common.loading")}
        </p>
      ) : open ? (
        <>
          <div className="flex min-w-0 flex-col">
            <h3 dir="auto" className="truncate text-base font-semibold">
              {open.name}
            </h3>
            <p className="truncate text-xs text-[var(--muted)]">
              {t("stickers.by", { name: iso(open.owner.name) })} · {countWords(open.stickers.length)}
            </p>
          </div>
          <div className="grid max-h-[min(34vh,300px)] grid-cols-5 gap-1 overflow-y-auto p-0.5">
            {open.stickers.map((x) => (
              <StickerButton
                key={x.id}
                sticker={x}
                size={56}
                className="aspect-square w-full"
                selected={sticker?.id === x.id}
                onClick={() => setSticker(x)}
              />
            ))}
          </div>
        </>
      ) : (
        <p className="text-center text-sm text-[var(--muted)]">
          {t(
            pack === "private" && sticker
              ? "stickers.private"
              : pack === "private"
                ? "stickers.privateLink"
                : "stickers.gone",
          )}
        </p>
      )}
      <div className="flex flex-col gap-2 [&_button]:h-10 max-md:[&_button]:h-11">
        {open?.canEdit ? (
          <Button
            onClick={() =>
              openSheet({
                _tag: "EditStickerPack",
                packId: open.id,
                groupId: open.owner._tag === "Group" ? open.owner.groupId : null,
              })
            }
          >
            <Icon name="edit" size={16} />
            {t("stickers.editPack")}
          </Button>
        ) : added ? (
          <Button variant="danger" disabled={busy} onClick={() => run(act.addPack(s.packId, false))}>
            {t("stickers.removePack")}
          </Button>
        ) : // A Group's pack is in my tab already, for as long as I'm in the Group.
        open && !lib.groupPacks.some((p) => p.id === open.id) ? (
          <Button variant="primary" disabled={busy} onClick={() => run(act.addPack(open.id, true))}>
            {t("stickers.addPack")} · {countWords(open.stickers.length)}
          </Button>
        ) : null}
        {sticker ? (
          <div className="grid grid-cols-2 gap-2 max-md:[&_button]:gap-1 max-md:[&_button]:px-1 max-md:[&_button]:text-[13px]">
            <Button
              className="px-2"
              disabled={busy}
              aria-pressed={saved}
              onClick={() => run(act.save(sticker, !saved))}
            >
              <Icon name="star" size={16} />
              <span className="truncate">{t(saved ? "stickers.unsave" : "stickers.save")}</span>
            </Button>
            <Button className="px-2" onClick={() => setPicking(true)}>
              <Icon name="plus" size={16} />
              <span className="truncate">{t("stickers.addToMine")}</span>
            </Button>
          </div>
        ) : null}
        {open?.share === "link" ? (
          <Button variant="ghost" onClick={() => void act.copyLink(open.id)}>
            <Icon name="link" size={16} />
            {t("stickers.copyLink")}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

/** A pack link in a message, as a card that opens the pack; `otherwise` for one I can't have: private, or gone. */
export const PackCard = ({ packId, otherwise }: { packId: string; otherwise: ReactNode }) => {
  const pack = usePack(packId)
  if (pack === null) return null
  if (typeof pack === "string") return otherwise
  return (
    // A div with a clear button over it, of a fixed height: Android sizes a <button> to its content, and the bubble
    // around it by what it held before the pack arrived.
    <div
      data-pack-card=""
      className="relative flex w-72 max-w-full shrink-0 items-center gap-3 overflow-hidden rounded-lg px-2"
      style={{ height: CARD }}
    >
      <span aria-hidden="true" className="absolute inset-0 bg-current opacity-10" />
      {pack.stickers[0] ? <StickerPicture sticker={pack.stickers[0]} size={52} /> : <Icon name="sticker" size={32} />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span dir="auto" className="truncate text-sm font-semibold">
          {pack.name}
        </span>
        <span className="truncate text-xs opacity-75">
          {t("stickers.pack")} · {countWords(pack.stickers.length)}
        </span>
      </span>
      <button
        type="button"
        aria-label={t("stickers.openPack", { name: pack.name })}
        className="absolute inset-0 border-0 bg-transparent"
        onClick={() => openSheet({ _tag: "StickerPack", packId, sticker: null })}
      />
    </div>
  )
}
const CARD = 68

/** `/stickers/:packId`: the pack's sheet over my chats. */
export const StickerPackRoute = ({ packId }: { packId: string }) => {
  useEffect(() => {
    openSheet({ _tag: "StickerPack", packId, sticker: null })
    goHome()
  }, [packId])
  return null
}
