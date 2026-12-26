// What I wrote and didn't send, and what I sent and didn't get out, as this device keeps it: one text per account.
import { onEnterAccount, onForgetAccount } from "../../../session/account.ts"
import type { Pending, Ui } from "../../../app/ui.ts"

export type Unsent = Pick<Ui, "drafts" | "stickerPicks" | "replyingTo" | "linkDismissed" | "internalNote" | "pending">
const VERSION = 1

const only = <A>(all: Readonly<Record<string, A>>, keep: (key: string, value: A) => boolean) =>
  Object.fromEntries(Object.entries(all).filter(([k, v]) => keep(k, v)))

export const writeUnsent = (u: Unsent): string | null => {
  // An edit (`e:…`) isn't mine alone: the message may have changed by the time I am back.
  const mine = (key: string) => !key.startsWith("e:")
  const drafts = only(u.drafts, (k, v) => mine(k) && v.trim() !== "")
  const written = (key: string) => key in drafts
  const replyingTo = only(u.replyingTo, mine)
  if ([drafts, replyingTo, u.pending].every((x) => Object.keys(x).length === 0)) return null
  return JSON.stringify({
    v: VERSION,
    drafts,
    replyingTo,
    stickerPicks: only(u.stickerPicks, written),
    linkDismissed: only(u.linkDismissed, written),
    internalNote: only(u.internalNote, mine),
    pending: u.pending,
  })
}

/** Null for nothing, or for what this version can't read. */
export const readUnsent = (text: string | null): Unsent | null => {
  if (text === null) return null
  try {
    const got = JSON.parse(text) as Unsent & { v: number }
    const parts = [got.drafts, got.replyingTo, got.stickerPicks, got.linkDismissed, got.internalNote, got.pending]
    if (got.v !== VERSION || !parts.every((x) => typeof x === "object" && x !== null)) return null
    const { v: _, ...unsent } = got
    return {
      ...unsent,
      pending: Object.fromEntries(
        Object.entries(got.pending).map(([id, p]): [string, Pending] => [
          id,
          {
            ...p,
            // Still on its way when the app closed: the server may have it, and the same clientId makes that one message.
            waiting: !p.failed,
            ...(p.files ? { progress: 0, files: p.files.map((f) => ({ ...f, uri: "" })) } : {}),
          },
        ]),
      ),
    }
  } catch {
    return null
  }
}

/** Where a message's file is kept. */
export const fileId = (clientId: string, key: string) => `${clientId}/${key}`
const filesOf = (pending: Unsent["pending"]) =>
  Object.values(pending).flatMap((p) => (p.files ?? []).map((f) => ({ id: fileId(p.clientId, f.key), file: f })))

export interface KeptFiles {
  /** Keeps what `uri` leads to; a file that can't be kept lasts until the app closes. */
  readonly keep: (id: string, uri: string) => Promise<void>
  /** An address for it in this run; null when it is gone. */
  readonly open: (id: string) => Promise<string | null>
  readonly drop: (id: string) => Promise<void>
}

/** Follows the account and the app's state; `save` after each change. */
export const makeUnsent = (io: {
  readonly read: (key: string) => string | null
  readonly write: (key: string, value: string | null) => void
  readonly get: () => Unsent
  readonly set: (f: (u: Unsent) => Partial<Unsent>) => void
  readonly files: KeptFiles
}) => {
  let who: string | null = null
  let kept = new Set<string>()
  let opening: Promise<unknown> = Promise.resolve()
  const at = (person: string) => `unsent.${person}`

  const save = () => {
    if (who === null) return
    const u = io.get()
    const files = filesOf(u.pending)
    const now = new Set(files.map((f) => f.id))
    for (const { id, file } of files) if (!kept.has(id) && file.uri !== "") void io.files.keep(id, file.uri)
    for (const id of kept) if (!now.has(id)) void io.files.drop(id)
    kept = now
    io.write(at(who), writeUnsent(u))
  }

  onForgetAccount((left) => {
    if (left && who !== null) {
      for (const id of kept) void io.files.drop(id)
      io.write(at(who), null)
    }
    who = null
    kept = new Set()
  })
  onEnterAccount((person) => {
    who = person
    const back = readUnsent(io.read(at(person)))
    if (!back) return
    const files = filesOf(back.pending)
    kept = new Set(files.map((f) => f.id))
    io.set(() => back)
    opening = Promise.all(files.map(async (f) => [f.id, await io.files.open(f.id).catch(() => null)] as const)).then(
      (found) => {
        if (who !== person || files.length === 0) return
        const uris = new Map(found)
        io.set((u) => ({
          pending: Object.fromEntries(
            Object.entries(u.pending).map(([id, p]) => [
              id,
              p.files
                ? { ...p, files: p.files.map((f) => ({ ...f, uri: f.uri || (uris.get(fileId(id, f.key)) ?? "") })) }
                : p,
            ]),
          ),
        }))
      },
    )
  })
  /** `opened`: once the kept files have their addresses. */
  return { save, opened: () => opening }
}
