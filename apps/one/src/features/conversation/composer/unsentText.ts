// What I wrote and didn't send, and what I sent and didn't get out, as this device keeps it: one text per account, which
// every open tab adds its own to, and the files of messages that didn't go at once.
import { accountLeftElsewhere, onEnterAccount, onLeavingAccount } from "../../../session/account.ts"
import type { Pending, Ui } from "../../../app/ui.ts"

const MAPS = ["drafts", "stickerPicks", "replyingTo", "linkDismissed", "internalNote", "pending"] as const
type Name = (typeof MAPS)[number]
export type Unsent = Pick<Ui, Name>
const VERSION = 1

/** The same maps with each value as its JSON: what two tabs compare. */
type Parts = Readonly<Record<Name, ReadonlyMap<string, string>>>
const partsBy = (f: (name: Name) => ReadonlyMap<string, string>): Parts =>
  Object.fromEntries(MAPS.map((name) => [name, f(name)])) as never
const NOTHING = partsBy(() => new Map())

/** What is worth keeping. An edit (`e:…`) isn't mine alone: the message may have changed by the time I am back. */
const partsOf = (u: Unsent): Parts => {
  const mine = (key: string) => !key.startsWith("e:")
  const written = (key: string) => mine(key) && (u.drafts[key] ?? "").trim() !== ""
  const keep: Record<Name, (key: string) => boolean> = {
    drafts: written,
    stickerPicks: written,
    linkDismissed: written,
    replyingTo: mine,
    internalNote: (key) => mine(key) && u.internalNote[key] === true,
    pending: () => true,
  }
  // The address of a file is of this run only, and how far it is changes many times a second.
  const plain = (p: Pending) => (p.files ? { ...p, progress: 0, files: p.files.map((f) => ({ ...f, uri: "" })) } : p)
  return partsBy(
    (name) =>
      new Map(
        Object.entries(u[name]).flatMap(([k, v]) =>
          keep[name](k) ? [[k, JSON.stringify(name === "pending" ? plain(v as Pending) : v)] as const] : [],
        ),
      ),
  )
}

const textOf = (parts: Parts): string | null => {
  // A note's switch alone is not worth a text.
  if (parts.drafts.size + parts.replyingTo.size + parts.pending.size === 0) return null
  const map = (name: Name) => `{${[...parts[name]].map(([k, v]) => `${JSON.stringify(k)}:${v}`).join(",")}}`
  return `{"v":${VERSION},${MAPS.map((name) => `"${name}":${map(name)}`).join(",")}}`
}

/** Null for nothing, or for what this version can't read. */
const parse = (text: string | null): Unsent | null => {
  if (text === null) return null
  try {
    const { v, ...got } = JSON.parse(text) as Unsent & { v: number }
    return v === VERSION && MAPS.every((name) => typeof got[name] === "object" && got[name] !== null) ? got : null
  } catch {
    return null
  }
}

/** `stored` with what changed here since `base`. Without `add`, only what is gone from here goes: never longer. */
const merge = (stored: Parts, base: Parts, mine: Parts, add = true): Parts =>
  partsBy((name) => {
    const out = new Map(stored[name])
    for (const k of base[name].keys()) if (!mine[name].has(k)) out.delete(k)
    if (add) for (const [k, v] of mine[name]) if (base[name].get(k) !== v) out.set(k, v)
    return out
  })
/** What `parts` says of the things that are here. */
const known = (parts: Parts, here: Parts): Parts =>
  partsBy((name) => new Map([...parts[name]].filter(([k]) => here[name].has(k))))

export const writeUnsent = (u: Unsent): string | null => textOf(partsOf(u))

/** Still on its way when the app closed: the server may have it, and the same clientId makes that one message. */
const revived = (p: Pending): Pending => ({ ...p, waiting: !p.failed })

export const readUnsent = (text: string | null): Unsent | null => {
  const got = parse(text)
  return got && { ...got, pending: Object.fromEntries(Object.entries(got.pending).map(([k, p]) => [k, revived(p)])) }
}

/** Where a message's file is kept. */
export const fileId = (clientId: string, key: string) => `${clientId}/${key}`
const filesOf = (pending: Unsent["pending"]) =>
  Object.values(pending).flatMap((p) => (p.files ?? []).map((f) => ({ id: fileId(p.clientId, f.key), file: f, p })))

export interface KeptFiles {
  /** Copies what `uri` leads to, when it is no bigger than `room`; false when it isn't kept. */
  readonly keep: (id: string, uri: string, room: number) => Promise<boolean>
  /** An address for it in this run; null when it is gone. */
  readonly open: (id: string) => Promise<string | null>
  readonly drop: (id: string) => Promise<void>
  readonly list: () => Promise<ReadonlyArray<{ readonly id: string; readonly size: number }>>
}

const ENTRY = "unsent."
/** Changes with every sign-out: a tab that doesn't know the last one has nothing to keep any more. */
const LEFT = "left"
/** All files together, in bytes. */
const ROOM = 200 * 1024 * 1024
/** A message that takes longer than this didn't go at once. */
const ONCE_MS = 2000

/** Follows the account and the app's state; `save` after each change, `heard` when another tab wrote. */
export const makeUnsent = (io: {
  readonly read: (key: string) => string | null
  /** False when there was no room for it. */
  readonly write: (key: string, value: string | null) => boolean
  readonly keys: () => ReadonlyArray<string>
  readonly get: () => Unsent
  readonly set: (f: (u: Unsent) => Partial<Unsent>) => void
  readonly files: KeptFiles
  readonly release: (uri: string) => void
  /** Something of mine only lasts until the app closes. */
  readonly full: () => void
  readonly room?: number
  readonly onceMs?: number
}) => {
  let who: string | null = null
  let left: string | null = null
  /** What the device had, as this tab last saw it, of the things it has in memory. */
  let base = NOTHING
  /** Files this device has, or is about to; `gone` once nothing here needs one any more. */
  let kept = new Map<string, { gone: boolean }>()
  /** The messages on their way, and whether that takes long. Its timer says so: a clock can be a moment behind it. */
  const long = new Map<string, boolean>()
  let opening: Promise<unknown> = Promise.resolve()
  let isFull = false

  // One after another: a copy that is still being made can then be taken away.
  let work: Promise<unknown> = Promise.resolve()
  const queue = (f: () => Promise<unknown>) => void (work = work.then(f).catch(() => {}))

  const full = (now: boolean) => {
    if (now && !isFull) io.full()
    isFull = now
  }

  const keepFile = (id: string, uri: string) => {
    const mine = { gone: false }
    kept.set(id, mine)
    queue(async () => {
      if (mine.gone) return
      const used = (await io.files.list()).reduce((n, f) => n + f.size, 0)
      const ok = await io.files.keep(id, uri, (io.room ?? ROOM) - used).catch(() => false)
      // Sent, taken back or signed out meanwhile.
      if (mine.gone) return io.files.drop(id)
      if (ok) return
      if (kept.get(id) === mine) kept.delete(id)
      full(true)
    })
  }
  const dropFile = (id: string) => {
    const it = kept.get(id)
    if (it) it.gone = true
    kept.delete(id)
    queue(() => (kept.has(id) ? Promise.resolve() : io.files.drop(id)))
  }
  const saveFiles = (pending: Unsent["pending"]) => {
    const files = filesOf(pending)
    const ids = new Set(files.map((f) => f.id))
    for (const id of [...kept.keys()]) if (!ids.has(id)) dropFile(id)
    for (const id of [...long.keys()]) if (!pending[id]) long.delete(id)
    const once = io.onceMs ?? ONCE_MS
    for (const { id, file, p } of files) {
      if (kept.has(id) || file.uri === "") continue
      if (!long.has(p.clientId)) {
        long.set(p.clientId, false)
        setTimeout(() => {
          if (!long.has(p.clientId)) return
          long.set(p.clientId, true)
          save()
        }, once)
      }
      if (p.failed || p.waiting || long.get(p.clientId)) keepFile(id, file.uri)
    }
  }

  const storedNow = () => {
    const got = parse(io.read(ENTRY + who))
    return got ? partsOf(got) : NOTHING
  }

  const save = () => {
    if (who === null) return
    if (io.read(LEFT) !== left) return leftElsewhere()
    const { pending } = io.get()
    const mine = partsOf(io.get())
    const stored = storedNow()
    const next = merge(stored, base, mine)
    const text = textOf(next)
    if (text === textOf(stored) || io.write(ENTRY + who, text)) {
      base = known(next, mine)
      if (kept.size === filesOf(pending).length) full(false)
    } else {
      // No room: at least what was sent or taken back goes, or it would be there again after a restart.
      const less = merge(stored, base, mine, false)
      if (!io.write(ENTRY + who, textOf(less))) io.write(ENTRY + who, null)
      base = known(less, mine)
      full(true)
    }
    saveFiles(pending)
  }

  /** Gives kept files that have none an address of this run. */
  const open = () => {
    const person = who
    const ids = filesOf(io.get().pending).flatMap(({ id, file }) => (file.uri === "" ? [id] : []))
    if (ids.length === 0) return
    for (const id of ids) if (!kept.has(id)) kept.set(id, { gone: false })
    opening = opening
      .then(() => Promise.all(ids.map(async (id) => [id, await io.files.open(id).catch(() => null)] as const)))
      .then((found) => {
        const uris = new Map(found)
        const used = new Set<string>()
        if (who === person)
          io.set((u) => ({
            pending: Object.fromEntries(
              Object.entries(u.pending).map(([k, p]) => [
                k,
                p.files
                  ? {
                      ...p,
                      files: p.files.map((f) => {
                        const uri = f.uri === "" ? uris.get(fileId(k, f.key)) : null
                        if (uri) used.add(uri)
                        return uri ? { ...f, uri } : f
                      }),
                    }
                  : p,
              ]),
            ),
          }))
        for (const [, uri] of found) if (uri && !used.has(uri)) io.release(uri)
      })
  }

  /** Takes over what another tab changed and this one didn't. */
  const heard = () => {
    if (who === null) return
    if (io.read(LEFT) !== left) return leftElsewhere()
    const mine = partsOf(io.get())
    const got = parse(io.read(ENTRY + who))
    const stored = got ? partsOf(got) : NOTHING
    const patch: Partial<Record<Name, Record<string, unknown>>> = {}
    const next = partsBy((name) => {
      const seen = new Map(base[name])
      const here = () => (patch[name] ??= { ...io.get()[name] })
      for (const k of new Set([...stored[name].keys(), ...base[name].keys()])) {
        const theirs = stored[name].get(k)
        const was = base[name].get(k)
        // The same as before, or changed here too: then mine is written with the next change.
        if (theirs === was || mine[name].get(k) !== was) continue
        if (theirs === undefined) {
          delete here()[k]
          seen.delete(k)
          continue
        }
        if (name === "pending") {
          const p = got!.pending[k]!
          // On its way from there: that tab says how it went.
          if (!p.failed && !p.waiting) continue
          const uris = new Map(io.get().pending[k]?.files?.map((f) => [f.key, f.uri]))
          here()[k] = p.files ? { ...p, files: p.files.map((f) => ({ ...f, uri: uris.get(f.key) ?? "" })) } : p
        } else here()[k] = got![name][k]
        seen.set(k, theirs)
      }
      return seen
    })
    if (Object.keys(patch).length === 0) return
    base = next
    io.set(() => patch as Partial<Unsent>)
    open()
  }

  /** Nothing of this account stays in this tab. */
  const letGo = () => {
    const uris = filesOf(io.get().pending).flatMap(({ file }) => (file.uri === "" ? [] : [file.uri]))
    // After the copies that still read them.
    queue(async () => uris.forEach(io.release))
    who = null
    base = NOTHING
    long.clear()
    isFull = false
  }
  const leftElsewhere = () => {
    letGo()
    for (const id of [...kept.keys()]) dropFile(id)
    accountLeftElsewhere()
  }

  onLeavingAccount((out) => {
    if (!out) {
      if (who === null) return
      // Their session ended and somebody else comes: they find all of it again.
      saveFiles(Object.fromEntries(Object.entries(io.get().pending).map(([k, p]) => [k, { ...p, waiting: !p.failed }])))
      save()
      if (who === null) return
      letGo()
      // The files stay on the device, also the ones still being copied; they are no longer this tab's to clear away.
      kept = new Map()
      return
    }
    letGo()
    for (const k of io.keys()) if (k.startsWith(ENTRY)) io.write(k, null)
    io.write(LEFT, Math.random().toString(36).slice(2))
    kept = new Map()
    // After any copy still being made, for whoever it was.
    queue(async () => {
      for (const f of await io.files.list()) await io.files.drop(f.id)
    })
  })
  onEnterAccount((person) => {
    who = person
    left = io.read(LEFT)
    const text = io.read(ENTRY + person)
    const got = parse(text)
    if (!got) return
    base = partsOf(got)
    io.set(() => readUnsent(text)!)
    open()
  })

  // What a tab that closed in the middle left behind: files no message names.
  queue(async () => {
    const files = await io.files.list()
    const named = new Set(
      io.keys().flatMap((k) => (k.startsWith(ENTRY) ? filesOf(parse(io.read(k))?.pending ?? {}).map((f) => f.id) : [])),
    )
    for (const f of files) if (!named.has(f.id) && !kept.has(f.id)) await io.files.drop(f.id)
  })

  /** `opened`: once the kept files have their addresses. */
  return { save, heard, opened: () => opening }
}
