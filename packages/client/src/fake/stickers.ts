// The fake server's stickers (specs/stickers/SPEC.md): the same rules as `stickers.*` on the server, over sample packs
// drawn here from simple shapes: two of mine (one sticker with a sound, one animated), one added, one Group pack, one
// anyone can add from its link, and someone's private one.
import {
  type GroupId,
  type MediaId,
  MAX_PACK_STICKERS,
  MAX_PACKS,
  MAX_SAVED_STICKERS,
  MAX_STICKER_BYTES,
  MAX_STICKER_SOUND_BYTES,
  MAX_STICKER_SOUND_MS,
  type MessageSticker,
  type Sticker,
  STICKER_SOUND_TYPES,
  STICKER_MOVED,
  STICKER_TYPES,
  type StickerCopies,
  StickerDraft,
  type StickerFormat,
  type StickerId,
  type StickerLibrary,
  type StickerPack,
  type StickerPackId,
  type StickerPackOwner,
  type StickerPackShare,
  type StickerSpan,
} from "@nawah/contracts"
import { Schema } from "effect"
import type { FakeDb } from "./db.ts"
import { FakeError } from "./db.ts"

type StoredPack = Omit<StickerPack, "canEdit">

const baseType = (contentType: string) => contentType.split(";")[0]!.trim().toLowerCase()

export class FakeStickers {
  private readonly packs = new Map<string, StoredPack>()
  /** Every sticker ever made: a deleted one still shows in messages, and in Saved. */
  private readonly stickers = new Map<string, Sticker>()
  /** Packs I made or added, in my order. */
  private mine: Array<string> = []
  /** Newest first. */
  private saved: Array<string> = []
  private next = 0

  constructor(private readonly db: FakeDb) {}

  // Fixed ids, so a pack's link still opens after a reload.
  private uuid() {
    this.next += 1
    return `00000000-0000-7000-8000-${this.next.toString(16).padStart(12, "0")}`
  }

  private canEdit(p: StoredPack) {
    return p.owner._tag === "Person"
      ? p.owner.personId === this.db.meId
      : this.db.roleBook.groupPermissions(p.owner.groupId, this.db.meId).includes("ManageStickers")
  }

  private view(p: StoredPack): StickerPack {
    return { ...p, canEdit: this.canEdit(p) }
  }

  private inGroup(groupId: string) {
    return this.db.members.some((m) => m.groupId === groupId && m.memberId === this.db.meId)
  }

  get library(): StickerLibrary {
    return {
      packs: this.mine.map((id) => this.view(this.packs.get(id)!)),
      groupPacks: [...this.packs.values()]
        .filter((p) => p.owner._tag === "Group" && this.inGroup(p.owner.groupId))
        .map((p) => this.view(p))
        .toSorted((a, b) => a.owner.name.localeCompare(b.owner.name)),
      saved: this.saved.map((id) => this.stickers.get(id)!),
    }
  }

  private readonly listeners = new Set<() => void>()

  /** `stickers.changes`. */
  listen(f: () => void) {
    this.listeners.add(f)
    return () => this.listeners.delete(f)
  }

  private changed(): StickerLibrary {
    for (const f of this.listeners) f()
    return this.library
  }

  private find(id: string): StoredPack {
    const pack = this.packs.get(id)
    if (!pack) throw new FakeError("NotFound", "sticker pack")
    return pack
  }

  private editable(id: string): StoredPack {
    const pack = this.find(id)
    if (!this.canEdit(pack)) throw new FakeError("Forbidden", "You can't change this pack")
    return pack
  }

  sticker(id: string): Sticker {
    const s = this.stickers.get(id)
    if (!s) throw new FakeError("NotFound", "sticker")
    return s
  }

  pack(id: string): StickerPack {
    const pack = this.find(id)
    const open =
      pack.share === "link" || this.canEdit(pack) || (pack.owner._tag === "Group" && this.inGroup(pack.owner.groupId))
    if (!open) throw new FakeError("Forbidden", "This pack is private")
    return this.view(pack)
  }

  private requireRoom() {
    if (this.mine.length >= MAX_PACKS) throw new FakeError("Invalid", `At most ${MAX_PACKS} packs`)
  }

  createPack(name: string, share: StickerPackShare, groupId: string | null): StickerPack {
    if (groupId === null) this.requireRoom()
    else if (!this.db.roleBook.groupPermissions(groupId, this.db.meId).includes("ManageStickers"))
      throw new FakeError("Forbidden", "You need the ManageStickers permission to do this")
    const owner: StickerPackOwner =
      groupId === null
        ? { _tag: "Person", personId: this.db.meId as never, name: this.db.people.get(this.db.meId)!.displayName }
        : { _tag: "Group", groupId: groupId as GroupId, name: this.db.groups.get(groupId)!.name }
    const pack = this.put(name, share, owner)
    if (groupId === null) this.mine.push(pack.id)
    this.changed()
    return this.view(pack)
  }

  private put(name: string, share: StickerPackShare, owner: StickerPackOwner): StoredPack {
    const pack: StoredPack = {
      id: `sp_${this.uuid()}` as StickerPackId,
      name,
      owner,
      share,
      stickers: [],
      createdAt: this.db.now(),
    }
    this.packs.set(pack.id, pack)
    return pack
  }

  updatePack(id: string, name: string, share: StickerPackShare): StickerPack {
    const pack = { ...this.editable(id), name, share }
    this.packs.set(id, pack)
    this.changed()
    return this.view(pack)
  }

  deletePack(id: string) {
    this.editable(id)
    this.packs.delete(id)
    this.mine = this.mine.filter((x) => x !== id)
    this.changed()
  }

  addPack(id: string, added: boolean): StickerLibrary {
    const pack = this.find(id)
    if (this.canEdit(pack)) throw new FakeError("Invalid", "This pack is already yours")
    if (added && !this.mine.includes(id)) {
      if (pack.share === "private") throw new FakeError("Forbidden", "This pack is private")
      this.requireRoom()
      this.mine.push(id)
    } else if (!added) this.mine = this.mine.filter((x) => x !== id)
    return this.changed()
  }

  reorderPacks(ids: ReadonlyArray<string>): StickerLibrary {
    if (ids.length !== this.mine.length || new Set(ids).size !== ids.length || ids.some((x) => !this.mine.includes(x)))
      throw new FakeError("Invalid", "Every pack, once each")
    this.mine = [...ids]
    return this.changed()
  }

  /** The sound's length, or null for none; Invalid for one the server refuses. */
  private soundOf(soundMediaId: string | null): number | null {
    if (soundMediaId === null) return null
    const m = this.db.media.get(soundMediaId)?.media
    if (!m) throw new FakeError("Invalid", "Unknown upload")
    if (!STICKER_SOUND_TYPES.includes(baseType(m.contentType)))
      throw new FakeError("Invalid", "This sound type can't be used")
    if (m.size > MAX_STICKER_SOUND_BYTES || (m.durationMs ?? 0) > MAX_STICKER_SOUND_MS)
      throw new FakeError("Invalid", "The sound is too long")
    return m.durationMs ?? 0
  }

  private setStickers(packId: string, f: (list: ReadonlyArray<Sticker>) => ReadonlyArray<Sticker>) {
    const pack = this.find(packId)
    this.packs.set(packId, { ...pack, stickers: f(pack.stickers) })
  }

  private append(packId: string, s: Omit<Sticker, "id" | "packId">): Sticker {
    if (this.find(packId).stickers.length >= MAX_PACK_STICKERS)
      throw new FakeError("Invalid", `At most ${MAX_PACK_STICKERS} stickers in a pack`)
    const sticker: Sticker = { ...s, id: `st_${this.uuid()}` as StickerId, packId: packId as StickerPackId }
    this.stickers.set(sticker.id, sticker)
    this.setStickers(packId, (list) => [...list, sticker])
    return sticker
  }

  /** What the server refuses when it reads the request. */
  private check(draft: StickerDraft) {
    if (!Schema.is(StickerDraft)(draft)) throw new FakeError("Invalid", "A sticker needs a name and 1 to 3 emoji")
  }

  add(packId: string, mediaId: string, draft: StickerDraft): Sticker {
    this.editable(packId)
    this.check(draft)
    const m = this.db.media.get(mediaId)?.media
    if (!m) throw new FakeError("Invalid", "Unknown upload")
    const format = STICKER_TYPES[baseType(m.contentType)]
    if (!format) throw new FakeError("Invalid", "This file type can't be a sticker")
    if (m.size > MAX_STICKER_BYTES) throw new FakeError("Invalid", "The file is too big for a sticker")
    const soundMs = this.soundOf(draft.soundMediaId)
    const { width, height } = m
    const sticker = this.append(packId, { ...draft, mediaId: m.id, format, width, height, soundMs })
    this.changed()
    return sticker
  }

  update(id: string, draft: StickerDraft): Sticker {
    const old = this.sticker(id)
    this.editable(old.packId)
    this.check(draft)
    const sticker = { ...old, ...draft, soundMs: this.soundOf(draft.soundMediaId) }
    this.stickers.set(id, sticker)
    this.setStickers(old.packId, (list) => list.map((s) => (s.id === id ? sticker : s)))
    this.changed()
    return sticker
  }

  remove(id: string) {
    const { packId } = this.sticker(id)
    this.editable(packId)
    this.setStickers(packId, (list) => list.filter((s) => s.id !== id))
    this.changed()
  }

  reorder(packId: string, ids: ReadonlyArray<string>): StickerPack {
    const { stickers } = this.editable(packId)
    if (ids.length !== stickers.length || new Set(ids).size !== ids.length)
      throw new FakeError("Invalid", "Every sticker, once each")
    const next = ids.map((id) => {
      const s = stickers.find((x) => x.id === id)
      if (!s) throw new FakeError("Invalid", "Every sticker, once each")
      return s
    })
    this.setStickers(packId, () => next)
    this.changed()
    return this.view(this.find(packId))
  }

  copy(stickerId: string, packIds: ReadonlyArray<string>): StickerCopies {
    const { id: _, packId: __, ...rest } = this.sticker(stickerId)
    // All or none: a full pack among them changes nothing.
    for (const id of packIds)
      if (this.editable(id).stickers.length >= MAX_PACK_STICKERS)
        throw new FakeError("Invalid", `At most ${MAX_PACK_STICKERS} stickers in a pack`)
    const created = [...new Set(packIds)].map((id) => this.append(id, rest).id)
    return { library: this.changed(), created }
  }

  save(stickerId: string, on: boolean): StickerLibrary {
    this.sticker(stickerId)
    const others = this.saved.filter((x) => x !== stickerId)
    if (on && others.length >= MAX_SAVED_STICKERS)
      throw new FakeError("Invalid", `At most ${MAX_SAVED_STICKERS} saved stickers`)
    this.saved = on ? [stickerId, ...others] : others
    return this.changed()
  }

  /** The spans of a body I send, as readers get them; Invalid when one isn't over its sticker's emoji. */
  resolve(body: string, spans: ReadonlyArray<StickerSpan> | undefined): ReadonlyArray<MessageSticker> {
    let from = 0
    return (spans ?? [])
      .toSorted((a, b) => a.start - b.start)
      .map(({ stickerId, start, end }) => {
        const sticker = this.sticker(stickerId)
        if (start < from || body.slice(start, end) !== sticker.tags[0]) throw new FakeError("Invalid", STICKER_MOVED)
        from = end
        return { sticker, start, end }
      })
  }

  // ---- sample packs ------------------------------------------------------------------------------

  seed(who: { readonly hussein: string; readonly omar: string; readonly zahraa: string; readonly team: string }) {
    const person = (personId: string): StickerPackOwner => ({
      _tag: "Person",
      personId: personId as never,
      name: this.db.people.get(personId)!.displayName,
    })
    const media = (contentType: string, url: string, durationMs?: number): MediaId =>
      this.db.addMedia(
        { name: "sticker", width: SIZE, height: SIZE, ...(durationMs ? { durationMs } : {}) },
        contentType,
        url.length,
        url,
      ).id
    const pack = (
      name: string,
      share: StickerPackShare,
      owner: StickerPackOwner,
      list: ReadonlyArray<readonly [name: string, tags: ReadonlyArray<string>, art: string, soundHz?: number]>,
    ) => {
      const p = this.put(name, share, owner)
      const stickers = list.map(([sticker, tags, art, hz]) => {
        const lottie = art.startsWith("{")
        return this.append(p.id, {
          mediaId: lottie
            ? media("application/json", `data:application/json;utf8,${encodeURIComponent(art)}`)
            : media("image/png", `data:image/svg+xml;utf8,${encodeURIComponent(art)}`),
          format: (lottie ? "lottie" : "image") satisfies StickerFormat,
          width: SIZE,
          height: SIZE,
          name: sticker,
          tags,
          soundMediaId: hz ? media("audio/wav", chime(hz), CHIME_MS) : null,
          soundMs: hz ? CHIME_MS : null,
        })
      })
      return { id: p.id, stickers }
    }
    const shapes = pack("Shape crew", "link", person(this.db.meId), [
      ["happy_square", ["😀", "🙂"], face(BODY.square, "#f59e0b", "open", "smile")],
      ["laughing_dot", ["😂"], face(BODY.circle, "#10b981", "shut", "laugh"), 520],
      ["bouncing_ball", ["🎉", "⚽"], bouncingBall()],
      ["sleepy_drop", ["😴", "💤"], face(BODY.drop, "#38bdf8", "shut", "flat")],
      ["shocked_star", ["😮", "⭐"], face(BODY.star, "#eab308", "open", "oh")],
      ["sad_cloud", ["😢"], face(BODY.cloud, "#94a3b8", "open", "frown")],
    ])
    const signs = pack("Desk signs", "private", person(this.db.meId), [
      ["ship_it", ["🚀"], sign("SHIP IT", "#2563eb")],
      ["on_it", ["👍"], sign("ON IT", "#16a34a")],
      ["brb", ["👋"], sign("BRB", "#db2777")],
    ])
    const plants = pack("Desk plants", "link", person(who.omar), [
      ["proud_plant", ["🌱", "😎"], plant("#22c55e", "open", "smile")],
      ["thirsty_plant", ["💧", "🥵"], plant("#a3a34a", "shut", "frown")],
      ["party_plant", ["🥳", "🎉"], plant("#ec4899", "open", "laugh")],
    ])
    pack("Team signs", "private", { _tag: "Group", groupId: who.team as never, name: "Nawah Team" }, [
      ["shipped", ["🚢", "🎉"], sign("SHIPPED", "#0f766e")],
      ["reviewed", ["✅"], sign("REVIEWED", "#7c3aed")],
      ["standup", ["⏰"], sign("STANDUP", "#ea580c")],
    ])
    const jellies = pack("Jelly tide", "link", person(who.zahraa), [
      ["calm_jelly", ["🪼", "😌"], jelly("#a78bfa", "shut", "smile")],
      ["wow_jelly", ["🤩", "😮"], jelly("#f472b6", "open", "oh")],
      ["giggly_jelly", ["😂", "🤭"], jelly("#22d3ee", "shut", "laugh"), 740],
      ["grumpy_jelly", ["😠"], jelly("#fb7185", "open", "frown")],
    ])
    const own = pack("Hussein's drafts", "private", person(who.hussein), [
      ["thinking_hex", ["🤔"], face(BODY.hex, "#6366f1", "open", "flat")],
    ])
    this.mine = [shapes.id, signs.id, plants.id]
    this.saved = [jellies.stickers[0]!.id]
    return { shapes, plants, jellies, own }
  }
}

// ---- the art: shapes with a face -------------------------------------------------------------------

const SIZE = 256
const svg = (inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${inner}</svg>`

const INK = "#1f2937"
/** Every body sits in the middle, so one set of eyes and mouths fits them all. */
const BODY = {
  square: "M58 40h140a22 22 0 0 1 22 22v132a22 22 0 0 1-22 22H58a22 22 0 0 1-22-22V62a22 22 0 0 1 22-22z",
  circle: "M128 32a96 96 0 1 0 0 192a96 96 0 0 0 0-192z",
  drop: "M128 20c36 48 80 84 80 128a80 80 0 0 1-160 0c0-44 44-80 80-128z",
  star: "M128 18l32 66 72 10-52 50 13 72-65-34-65 34 13-72-52-50 72-10z",
  cloud: "M74 196a46 46 0 0 1-6-91 62 62 0 0 1 116-18 50 50 0 0 1 4 109z",
  hex: "M128 24l90 52v104l-90 52-90-52V76z",
} as const

type Eyes = "open" | "shut"
type Mouth = "smile" | "laugh" | "flat" | "oh" | "frown"
const EYES: Record<Eyes, string> = {
  open: `<circle cx="98" cy="122" r="11" fill="${INK}"/><circle cx="158" cy="122" r="11" fill="${INK}"/><circle cx="102" cy="118" r="4" fill="#fff"/><circle cx="162" cy="118" r="4" fill="#fff"/>`,
  shut: `<path d="M84 124q14-14 28 0M144 124q14-14 28 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`,
}
const MOUTH: Record<Mouth, string> = {
  smile: `<path d="M100 152q28 26 56 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`,
  laugh: `<path d="M94 148h68q-4 38-34 38t-34-38z" fill="${INK}"/><path d="M110 174q18-10 36 0-18 14-36 0z" fill="#fb7185"/>`,
  flat: `<path d="M108 160h40" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`,
  oh: `<ellipse cx="128" cy="164" rx="13" ry="17" fill="${INK}"/>`,
  frown: `<path d="M102 172q26-24 52 0" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`,
}
const outlined = (d: string, color: string) =>
  `<path d="${d}" fill="${color}" stroke="#fff" stroke-width="12" stroke-linejoin="round" paint-order="stroke"/>`

const face = (body: string, color: string, eyes: Eyes, mouth: Mouth) =>
  svg(outlined(body, color) + EYES[eyes] + MOUTH[mouth])

const plant = (leaf: string, eyes: Eyes, mouth: Mouth) =>
  svg(
    outlined("M128 100C96 92 70 64 70 26c36 2 58 30 58 74zM128 100c32-8 58-36 58-74-36 2-58 30-58 74z", leaf) +
      outlined("M56 96h144l-16 126a14 14 0 0 1-14 12H86a14 14 0 0 1-14-12z", "#d97745") +
      EYES[eyes] +
      MOUTH[mouth],
  )

const jelly = (color: string, eyes: Eyes, mouth: Mouth) =>
  svg(
    `<path d="M72 190q-12 24 4 48M110 194q-10 22 4 48M148 194q12 22-2 48M184 190q12 24-4 48" fill="none" stroke="${color}" stroke-width="12" stroke-linecap="round"/>` +
      outlined("M30 196C24 92 66 22 128 22s104 70 98 174q-16 14-33 0t-32 0-33 0-33 0-32 0-33 0z", color) +
      EYES[eyes] +
      MOUTH[mouth],
  )

const sign = (text: string, color: string) =>
  svg(
    `<g transform="rotate(-6 128 128)"><rect x="18" y="78" width="220" height="100" rx="24" fill="${color}" stroke="#fff" stroke-width="10"/>` +
      `<text x="128" y="142" text-anchor="middle" textLength="180" lengthAdjust="spacingAndGlyphs" font-family="sans-serif" font-weight="800" font-size="42" fill="#fff">${text}</text></g>`,
  )

/** A Lottie file: a ball that falls, flattens and jumps back, over its shadow; 1.2 s. */
const bouncingBall = () => {
  const ease = { i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } }
  const key = (t: number, s: ReadonlyArray<number>) => ({ t, s, ...ease })
  const still = (k: unknown) => ({ a: 0, k })
  const moving = (k: ReadonlyArray<unknown>) => ({ a: 1, k })
  const ellipse = (w: number, h: number, rgb: ReadonlyArray<number>, x = 0, y = 0) => ({
    ty: "gr",
    it: [
      { ty: "el", p: still([0, 0]), s: still([w, h]) },
      { ty: "fl", c: still([...rgb, 1]), o: still(100), r: 1 },
      { ty: "tr", p: still([x, y]), a: still([0, 0]), s: still([100, 100]), r: still(0), o: still(100) },
    ],
  })
  const layer = (ind: number, nm: string, ks: object, shapes: ReadonlyArray<unknown>) => ({
    ddd: 0,
    ind,
    ty: 4,
    nm,
    sr: 1,
    ks: { o: still(100), r: still(0), a: still([0, 0, 0]), ...ks },
    ao: 0,
    shapes,
    ip: 0,
    op: 36,
    st: 0,
    bm: 0,
  })
  return JSON.stringify({
    v: "5.7.0",
    fr: 30,
    ip: 0,
    op: 36,
    w: SIZE,
    h: SIZE,
    nm: "bouncing ball",
    ddd: 0,
    assets: [],
    layers: [
      layer(
        1,
        "ball",
        {
          p: moving([key(0, [128, 74, 0]), key(18, [128, 172, 0]), key(36, [128, 74, 0])]),
          s: moving([
            key(0, [100, 100, 100]),
            key(15, [96, 106, 100]),
            key(18, [116, 82, 100]),
            key(22, [96, 106, 100]),
            key(36, [100, 100, 100]),
          ]),
        },
        [ellipse(28, 20, [1, 1, 1], -24, -32), ellipse(120, 120, [0.93, 0.28, 0.6])],
      ),
      layer(
        2,
        "shadow",
        {
          o: still(25),
          p: still([128, 232, 0]),
          s: moving([key(0, [60, 60, 100]), key(18, [110, 110, 100]), key(36, [60, 60, 100])]),
        },
        [ellipse(110, 18, [0.12, 0.16, 0.22])],
      ),
    ],
  })
}

const CHIME_MS = 900
/** Two soft notes, as a WAV data URL (8-bit mono, 8 kHz). */
const chime = (hz: number): string => {
  const rate = 8000
  const n = (rate * CHIME_MS) / 1000
  const head = new DataView(new ArrayBuffer(44))
  const text = (at: number, s: string) => [...s].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)))
  text(0, "RIFF")
  head.setUint32(4, 36 + n, true)
  text(8, "WAVEfmt ")
  head.setUint32(16, 16, true)
  head.setUint16(20, 1, true)
  head.setUint16(22, 1, true)
  head.setUint32(24, rate, true)
  head.setUint32(28, rate, true)
  head.setUint16(32, 1, true)
  head.setUint16(34, 8, true)
  text(36, "data")
  head.setUint32(40, n, true)
  let binary = String.fromCharCode(...new Uint8Array(head.buffer))
  for (let i = 0; i < n; i++) {
    const second = i >= n / 2
    const t = (second ? i - n / 2 : i) / rate
    binary += String.fromCharCode(
      128 + Math.round(70 * Math.exp(-6 * t) * Math.sin(2 * Math.PI * hz * (second ? 1.5 : 1) * t)),
    )
  }
  return `data:audio/wav;base64,${btoa(binary)}`
}
