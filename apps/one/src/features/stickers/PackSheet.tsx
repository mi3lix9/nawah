// A sticker's pack, opened by tapping a sticker or a pack link: its stickers and Add; a tap on one shows it large, with
// what can be done with it. Of someone else's private pack only the tapped sticker shows, to save or copy. Also the pack
// link's card in a chat, and the link's own route.
import { canReport, isAddedPack, isSavedSticker, packOf, sameId, stickerLibrary } from "@nawah/client"
import { type Sticker, type StickerPack, StickerPackId } from "@nawah/contracts"
import { Schema } from "effect"
import { One } from "one"
import { type ReactNode, useEffect, useState } from "react"
import { goHome } from "../../app/nav.ts"
import { getUi, openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Failed, Icon, IconButton, Row, RowGroup, Sheet, Skeleton } from "../../ui/index.ts"
import { mountedComposers, sendSticker, stickerInDraft } from "../conversation/composer/send.ts"
import { useMediaUrl } from "../conversation/message/useMediaUrl.ts"
import { openReport } from "../reports/open.ts"
import { useStickerActions } from "./actions.ts"
import { StickerGrid } from "./Grid.tsx"
import { countWords, usePackPicker } from "./PackPicker.tsx"
import { StickerPicture } from "./Sticker.tsx"
import { close, type Of } from "./StickerSheets.tsx"

/** null: on its way; "private" and "gone" when I can't have it. */
type Pack = StickerPack | "private" | "gone" | "failed" | null

const isPackId = Schema.is(StickerPackId)

/** The pack: from my library at once, else asked for. */
const usePack = (packId: string): { readonly pack: Pack; readonly retry: () => void } => {
  const session = useSession()
  const known = packOf(stickerLibrary(useSessionState().store), packId)
  const [got, setGot] = useState<Pack>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (known) return
    // Not an address of a pack: the server wouldn't take it, however often it is asked.
    if (!isPackId(packId)) return setGot("gone")
    let live = true
    setGot(null)
    session.call("stickers.pack", { id: packId as never }).then(
      (p) => live && setGot(p),
      (e: Error & { _tag?: string }) =>
        live && setGot(e._tag === "Forbidden" ? "private" : e._tag === "NotFound" ? "gone" : "failed"),
    )
    return () => {
      live = false
    }
  }, [session, packId, known === undefined, tries])
  return { pack: known ?? got, retry: () => setTries((n) => n + 1) }
}

/** The composer on screen a sticker can be sent from: an open Thread's before its chat's. */
const composerNow = () => {
  const keys = [...mountedComposers].filter((k) => !k.startsWith("e:"))
  const thread = getUi().threadRootId
  return keys.find((k) => thread !== null && k === `t:${thread}`) ?? keys.at(-1) ?? null
}

export const PackSheet = ({ s, open }: { s: Of<"StickerPack">; open: boolean }) => {
  const session = useSession()
  const { store } = useSessionState()
  const act = useStickerActions()
  const { pack, retry } = usePack(s.packId)
  const lib = stickerLibrary(store)
  const [sticker, setSticker] = useState<Sticker | null>(s.sticker)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [composer] = useState(composerNow)
  const sound = useMediaUrl(sticker?.soundMediaId ?? null)
  const run = (p: Promise<unknown>, done?: () => void) => {
    setBusy(true)
    void p.then((ok) => {
      setBusy(false)
      if (ok) done?.()
    })
  }
  const picker = usePackPicker({
    adding: sticker,
    busy,
    onAdd: (ids) => sticker && run(act.copy(sticker, ids), close),
  })
  if (picking && sticker)
    return (
      <Sheet
        label={t("stick.which")}
        title={t("stick.which")}
        open={open}
        onCancel={close}
        onBack={() => setPicking(false)}
        sizeKey="picking"
        foot={picker.foot}
      >
        {picker.body}
      </Sheet>
    )

  const got = pack !== null && typeof pack !== "string" ? pack : null
  const name = got?.name ?? t("stickers.pack")
  if (sticker)
    return (
      <Sheet
        label={`:${sticker.name}:`}
        title={<bdi>{got ? name : `:${sticker.name}:`}</bdi>}
        open={open}
        onCancel={close}
        sizeKey="one"
        {...(got ? { onBack: () => setSticker(null) } : {})}
      >
        <div data-pack-sheet="" className="flex flex-col gap-3 px-2 pb-3">
          <div className="flex justify-center py-1">
            <StickerPicture key={sticker.id} sticker={sticker} size={180} loop />
          </div>
          {pack === "private" ? (
            <p className="m-0 px-2 text-center text-sub text-muted">{t("stickers.private")}</p>
          ) : null}
          <RowGroup className="bg-field">
            {composer ? (
              <Row
                icon="send"
                flat
                label={t("stick.send")}
                onClick={() => (close(), sendSticker(session, composer, sticker))}
              />
            ) : null}
            {composer ? (
              <Row
                icon="edit"
                flat
                label={t("stick.inText")}
                onClick={() => (close(), stickerInDraft(composer, sticker))}
              />
            ) : null}
            {sticker.soundMediaId ? (
              <Row
                icon="volume"
                flat
                disabled={!sound}
                label={t("stick.play")}
                onClick={() => sound && void One.Audio.play(sound).catch(() => {})}
              />
            ) : null}
            <Row
              icon="star"
              flat
              disabled={busy}
              label={t(isSavedSticker(lib, sticker.id) ? "stick.unsave" : "stick.save")}
              onClick={() => run(act.save(sticker, !isSavedSticker(lib, sticker.id)))}
            />
            <Row icon="plus" label={t("stick.addMine")} onClick={() => setPicking(true)} />
            {canReport(store, got?.owner._tag === "Person" ? got.owner.personId : null) ? (
              <Row
                icon="flag"
                tone="danger"
                label={t("report.do")}
                onClick={() => openReport({ kind: "sticker", id: sticker.id })}
              />
            ) : null}
          </RowGroup>
        </div>
      </Sheet>
    )

  const added = isAddedPack(lib, s.packId)
  const link =
    got?.share === "link" ? (
      <IconButton label={t("stickers.copyLink")} icon="link" onClick={() => void act.copyLink(got.id)} />
    ) : null
  const main = got?.canEdit ? (
    <Button
      variant="main"
      className="min-h-12.5 flex-1"
      onClick={() =>
        openSheet({
          _tag: "EditStickerPack",
          packId: got.id,
          groupId: got.owner._tag === "Group" ? got.owner.groupId : null,
        })
      }
    >
      <Icon name="edit" size={20} />
      {t("stickers.editPack")}
    </Button>
  ) : added ? (
    <Button className="min-h-12.5 flex-1" busy={busy} onClick={() => run(act.addPack(s.packId, false))}>
      {t("stickers.removePack")}
    </Button>
  ) : // A Group's pack is in my tab already, for as long as I'm in the Group.
  got && !lib.groupPacks.some((p) => p.id === got.id) ? (
    <Button variant="main" className="min-h-12.5 flex-1" busy={busy} onClick={() => run(act.addPack(got.id, true))}>
      <Icon name="plus" size={20} />
      {t("stickers.addPack")}
    </Button>
  ) : null
  const by = got && sameId(got.owner._tag === "Person" ? got.owner.personId : null, store.me?.person.id)
  return (
    <Sheet
      label={name}
      title={<bdi>{name}</bdi>}
      open={open}
      onCancel={close}
      sizeKey={got ? "pack" : "loading"}
      foot={
        link || main ? (
          <div className="flex items-center gap-2">
            {link}
            {main}
          </div>
        ) : null
      }
    >
      <div data-pack-sheet="" className="flex flex-col gap-2 pb-2">
        {pack === null ? (
          <div role="status" aria-label={t("common.loading")} className="grid grid-cols-4 gap-2 px-3 pb-3">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="aspect-square w-full rounded-control" />
            ))}
          </div>
        ) : got ? (
          <>
            <p className="m-0 px-4 text-sub text-muted">
              {by
                ? t("stick.yours", { count: countWords(got.stickers.length) })
                : t("stick.madeBy", { name: iso(got.owner.name), count: countWords(got.stickers.length) })}
            </p>
            <StickerGrid stickers={got.stickers} onPick={setSticker} />
          </>
        ) : pack === "failed" ? (
          <Failed onRetry={retry} />
        ) : (
          <p className="m-0 px-6 pt-2 pb-6 text-center text-muted">
            {t(pack === "private" ? "stickers.privateLink" : "stickers.gone")}
          </p>
        )}
      </div>
    </Sheet>
  )
}

/** A pack link in a message, as a card that opens the pack; `otherwise` for one I can't have: private, or gone. */
export const PackCard = ({ packId, otherwise }: { packId: string; otherwise: ReactNode }) => {
  const { pack } = usePack(packId)
  // Its place from the start: a row that grows later moves what is being read.
  if (pack === null) return <div aria-hidden="true" style={{ height: CARD }} />
  if (typeof pack === "string") return otherwise
  return (
    // A div with a clear button over it, of a fixed height: Android sizes a <button> to its content, and the bubble
    // around it by what it held before the pack arrived.
    <div
      data-pack-card=""
      className="relative flex w-72 max-w-full shrink-0 items-center gap-3 overflow-hidden rounded-control px-2"
      style={{ height: CARD }}
    >
      <span aria-hidden="true" className="absolute inset-0 bg-current opacity-10" />
      {pack.stickers[0] ? <StickerPicture sticker={pack.stickers[0]} size={52} /> : <Icon name="sticker" size={32} />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span dir="auto" className="block truncate font-semibold">
          {pack.name}
        </span>
        <span className="truncate text-meta opacity-75">
          {t("stickers.pack")} · {countWords(pack.stickers.length)}
        </span>
      </span>
      <span aria-hidden="true" className="shrink-0 pe-2 text-sub font-semibold">
        {t("see.openPack")}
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
