// Sticker calls. Each answer goes into the store at once; `stickers.changes` then keeps every device in step. Failures
// show as a toast with the server's words.
import {
  dropPack,
  dropSticker,
  moveItem,
  pushRecent,
  reorderPacks,
  stickerLibrary,
  upsertPack,
  upsertSticker,
  withStickers,
} from "@nawah/client"
import type { Sticker, StickerDraft, StickerLibrary, StickerPack, StickerPackShare } from "@nawah/contracts"
import { One } from "one"
import { stickerPackHref } from "../../app/route.ts"
import { setUi } from "../../app/ui.ts"
import { namesOf, t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { inStore, saveInTurn } from "../../session/saveInTurn.ts"
import { useToast } from "../../ui/index.ts"
import { appOrigin } from "../group/origin"

/** The sticker joins Recent on this device. */
export const usedSticker = (id: string) => setUi((u) => ({ recentStickers: pushRecent(u.recentStickers, id) }))

export const packUrl = (packId: string) => `${appOrigin()}${stickerPackHref(packId)}`

export const useStickerActions = () => {
  const session = useSession()
  const toast = useToast()
  /** Toasts the failure; the promise then resolves to undefined. */
  const fail = (e: Error): undefined => {
    toast(e.message)
    return undefined
  }
  const change = (f: (lib: StickerLibrary) => StickerLibrary) =>
    session.update((s) => withStickers(s, f(stickerLibrary(s))))
  const set = (library: StickerLibrary) => {
    change(() => library)
    return library
  }
  const library = () => stickerLibrary(session.getState().store)
  const remove = (id: string) =>
    session.call("stickers.remove", { id: id as never }).then(() => change((l) => dropSticker(l, id)), fail)
  return {
    createPack: (name: string, groupId: string | null) =>
      session
        .call("stickers.createPack", { name: name.trim(), share: "private", groupId: groupId as never })
        .then((p) => {
          change((l) => upsertPack(l, p))
          return p
        }, fail),
    updatePack: (pack: StickerPack, patch: { readonly name?: string; readonly share?: StickerPackShare }) =>
      session
        .call("stickers.updatePack", { id: pack.id, name: patch.name ?? pack.name, share: patch.share ?? pack.share })
        .then((p) => change((l) => upsertPack(l, p)), fail),
    deletePack: (packId: string) =>
      session.call("stickers.deletePack", { id: packId as never }).then(() => {
        change((l) => dropPack(l, packId))
        toast(t("stickers.packDeleted"))
      }, fail),
    addPack: (packId: string, added: boolean) =>
      session.call("stickers.addPack", { id: packId as never, added }).then((l) => {
        toast(t(added ? "stickers.packAdded" : "stickers.packRemoved"))
        return set(l)
      }, fail),
    /** Moves one; the others may be moving too. */
    movePack: (packId: string, to: number) =>
      saveInTurn(
        inStore<ReadonlyArray<string>>(
          session,
          "packOrder",
          (s) => stickerLibrary(s).packs.map((p) => p.id),
          (s, ids) => withStickers(s, reorderPacks(stickerLibrary(s), ids)),
        ),
        (ids) => (ids.includes(packId) ? moveItem(ids, ids.indexOf(packId), to) : undefined),
        (ids) =>
          session.call("stickers.reorderPacks", { ids: ids as never }).then((l) => set(l).packs.map((p) => p.id)),
      ).catch(fail),
    reorder: (pack: StickerPack, stickers: ReadonlyArray<Sticker>) => {
      change((l) => upsertPack(l, { ...pack, stickers }))
      return session.call("stickers.reorder", { packId: pack.id, ids: stickers.map((s) => s.id) }).then(
        (p) => change((l) => upsertPack(l, p)),
        (e: Error) => {
          change((l) => upsertPack(l, pack))
          return fail(e)
        },
      )
    },
    save: (sticker: Sticker, saved: boolean) =>
      session.call("stickers.save", { stickerId: sticker.id, saved }).then((l) => {
        toast(t(saved ? "stickers.saved" : "stickers.unsaved"))
        return set(l)
      }, fail),
    /** "Add to my pack": copies into `packIds`, with Undo, which takes the copies out again. */
    copy: (sticker: Sticker, packIds: ReadonlyArray<string>) =>
      session.call("stickers.copy", { stickerId: sticker.id, packIds: packIds as never }).then((copies) => {
        const after = set(copies.library)
        const names = after.packs.concat(after.groupPacks).flatMap((p) => (packIds.includes(p.id) ? [p.name] : []))
        toast(t("stickers.addedTo", { name: namesOf(names) }), {
          label: t("stickers.undo"),
          onClick: () => void Promise.all(copies.created.map(remove)),
        })
        return after
      }, fail),
    update: (id: string, draft: StickerDraft) =>
      session.call("stickers.update", { id: id as never, draft }).then((s) => {
        change((l) => upsertSticker(l, s))
        return s
      }, fail),
    remove,
    /** A new sticker from a prepared file: uploads it and its sound, adds it to the first pack, copies it to the rest. */
    make: async (
      file: { readonly blob: Blob; readonly width: number; readonly height: number },
      draft: Omit<StickerDraft, "soundMediaId">,
      sound: { readonly blob: Blob; readonly ms: number } | null,
      packIds: ReadonlyArray<string>,
    ) => {
      const size = file.width > 0 ? { width: file.width, height: file.height } : {}
      const media = await session.upload(file.blob, { name: draft.name, ...size })
      const soundMedia = sound && (await session.upload(sound.blob, { name: draft.name, durationMs: sound.ms }))
      const [first, ...others] = packIds
      const sticker = await session.call("stickers.add", {
        packId: first as never,
        mediaId: media.id,
        draft: { ...draft, soundMediaId: soundMedia?.id ?? null },
      })
      change((l) => upsertSticker(l, sticker))
      if (others.length > 0)
        set((await session.call("stickers.copy", { stickerId: sticker.id, packIds: others as never })).library)
      return sticker
    },
    uploadSound: (sound: { readonly blob: Blob; readonly ms: number }) =>
      session.upload(sound.blob, { name: "sound", durationMs: sound.ms }),
    copyLink: (packId: string) =>
      One.Clipboard.setString(packUrl(packId)).then(
        (ok) => toast(ok === false ? t("copyFailed") : t("common.copied")),
        () => toast(t("copyFailed")),
      ),
  }
}
