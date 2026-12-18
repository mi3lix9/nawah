// Pure logic of the attach sheet: what a tab's form sends, and picked files. The App's handlers call these.
import type { NewContent } from "@nawah/contracts"
import { MAX_ALBUM, MAX_MEDIA_BYTES } from "@nawah/contracts"
import { type AttachTab, isAlbumImage, overLimit, parseCoords, pollOf, todoOf, uploadMetaOf } from "@nawah/client"
import type { Attach, Model, Pending, Picked, Upload } from "../../app/model.ts"
import type { SendArgs } from "../conversation/update.ts"

export const emptyAttach = (draftKey: string, tab: AttachTab): Attach => ({
  draftKey,
  tab,
  expanded: false,
  pool: [],
  selected: [],
  caption: "",
  poll: { question: "", options: ["", ""], multiple: false, anonymous: true },
  todo: { title: "", items: ["", ""], othersCanMark: true },
  location: { latitude: "", longitude: "", link: "", title: "", locating: false },
  contact: { query: "", name: "", phone: "", email: "" },
  error: null,
})

/** Adds picks to the pool and selects the new ones (up to MAX_ALBUM selected). */
export const pickAttach = (a: Attach, items: ReadonlyArray<Picked>): Attach => {
  const fresh = items.filter((p) => !a.pool.some((x) => x.key === p.key))
  const selected = [...a.selected, ...items.filter((p) => !a.selected.some((x) => x.key === p.key))]
  return { ...a, pool: [...a.pool, ...fresh], selected: selected.slice(0, MAX_ALBUM), error: null }
}

/** The files the server would take; `tooBig` says some were left out. */
export const withinLimit = (files: ReadonlyArray<File>) => {
  const ok = files.filter((f) => f.size <= MAX_MEDIA_BYTES)
  return { ok, tooBig: ok.length < files.length }
}

/** What Gallery takes: photos the server stores as images, and video; `refused` says others were left out. */
export const forGallery = (files: ReadonlyArray<File>) => {
  const ok = files.filter((f) => isAlbumImage(f.type) || f.type.startsWith("video/"))
  return { ok, refused: ok.length < files.length }
}

type Held = { readonly key: string; readonly url: string }
const heldBy = (m: Model): ReadonlyArray<Held> => [
  ...(m.ui.attach?.pool ?? []),
  ...Object.values(m.ui.pending).flatMap((p) => (p.uploads ?? []).map((u) => ({ key: u.key, url: u.preview }))),
]

/** The files `before` held (in the open menu, or in a pending message) that `after` doesn't: free them. */
export const releasedBy = (before: Model, after: Model): ReadonlyArray<Held> => {
  const keep = new Set(heldBy(after).map((h) => h.key))
  const seen = new Set<string>()
  return heldBy(before)
    .filter((h) => !keep.has(h.key) && !seen.has(h.key) && seen.add(h.key))
    .map(({ key, url }) => ({ key, url }))
}

/** A point from typed latitude and longitude, else from a pasted maps link (Google, Apple, OpenStreetMap, geo:). */
export const parseLocation = (latitude: string, longitude: string, link: string) => {
  if (latitude.trim() !== "" || longitude.trim() !== "") return parseCoords(`${latitude}, ${longitude}`)
  try {
    return parseCoords(decodeURIComponent(link))
  } catch {
    return null // half-typed "100%" isn't percent-encoding
  }
}

/** `X-Nawah-Media` for a pick: the File tab sends files and the Audio tab audio, whatever their type. */
const uploadMeta = (p: Picked, tab: AttachTab) =>
  uploadMetaOf({ ...p, kind: tab === "file" ? "file" : tab === "audio" ? "audio" : undefined })

const rowsOf = (xs: ReadonlyArray<string>, prefix: string) => xs.map((text, i) => ({ id: `${prefix}${i + 1}`, text }))

export interface Payload {
  readonly body: string
  readonly content: NewContent | null
  readonly uploads: ReadonlyArray<Upload>
}

/** What the open tab sends, or null while its form isn't complete. `member`: the Contact tab's picked member. */
export const payloadOf = (a: Attach, member: { readonly id: string; readonly name: string } | null): Payload | null => {
  const body = a.caption.trim()
  if (overLimit(body)) return null
  const only = (content: NewContent): Payload => ({ body, content, uploads: [] })
  switch (a.tab) {
    case "gallery":
    case "file":
    case "audio":
      return a.selected.length === 0
        ? null
        : {
            body,
            content: null,
            uploads: a.selected.map((p) => ({
              key: p.key,
              type: p.type,
              size: p.size,
              meta: uploadMeta(p, a.tab),
              preview: p.url,
            })),
          }
    case "poll": {
      const poll = pollOf({ ...a.poll, options: rowsOf(a.poll.options, "o") })
      return poll && only({ _tag: "poll", poll })
    }
    case "todo": {
      const todo = todoOf({ ...a.todo, items: rowsOf(a.todo.items, "i") })
      return todo && only({ _tag: "todo", todo })
    }
    case "location": {
      const p = parseLocation(a.location.latitude, a.location.longitude, a.location.link)
      if (!p) return null
      const title = a.location.title.trim()
      return only({ _tag: "location", location: { ...p, title: title === "" ? null : title, address: null } })
    }
    case "contact": {
      if (member)
        return only({
          _tag: "contact",
          contact: { name: member.name, phone: null, email: null, memberId: member.id as never },
        })
      const name = a.contact.name.trim()
      const phone = a.contact.phone.trim()
      const email = a.contact.email.trim()
      if (name === "" || (phone === "" && email === "")) return null
      return only({
        _tag: "contact",
        contact: { name, phone: phone === "" ? null : phone, email: email === "" ? null : email, memberId: null },
      })
    }
  }
}

export interface SendContentArgs extends SendArgs {
  readonly content: NewContent | null
  readonly uploads: ReadonlyArray<Upload>
}

/**
 * Turns a payload into a pending message from the composer under `key` (it takes that composer's reply), and closes
 * the attach menu. Returns the args for `SendContent`.
 */
export const submitContent = (
  model: Model,
  key: string,
  target: { readonly conversationId: string; readonly threadRootId: string | null },
  payload: Payload,
): { readonly model: Model; readonly send: SendContentArgs } => {
  const clientId = `${model.ui.sessionId}-${model.ui.nextClient}`
  const send: SendContentArgs = {
    clientId,
    conversationId: target.conversationId,
    body: payload.body,
    threadRootId: target.threadRootId,
    alsoSentToRoom: target.threadRootId !== null && model.ui.alsoSendToRoom,
    replyToId: model.ui.replyingTo[key] ?? null,
    content: payload.content,
    uploads: payload.uploads,
  }
  const pending: Pending = {
    ...send,
    uploads: [...send.uploads],
    failed: false,
    ...(send.uploads.length > 0 ? { progress: 0 } : {}),
  }
  const { [key]: _, ...replyingTo } = model.ui.replyingTo
  return {
    send,
    model: {
      ...model,
      ui: {
        ...model.ui,
        attach: null,
        replyingTo,
        nextClient: model.ui.nextClient + 1,
        alsoSendToRoom: false,
        pending: { ...model.ui.pending, [clientId]: pending },
      },
    },
  }
}
