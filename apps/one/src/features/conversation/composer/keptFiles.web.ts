// The files of messages that aren't sent yet, in the browser's own database: an object URL ends with the page.
import type { KeptFiles } from "./unsentText.ts"

const STORE = "files"
let open: Promise<IDBDatabase> | null = null
const db = () =>
  (open ??= new Promise((ok, no) => {
    const r = indexedDB.open("nawah-unsent", 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE)
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  }))
const run = async <A>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<A>): Promise<A> => {
  const store = (await db()).transaction(STORE, mode).objectStore(STORE)
  return new Promise((ok, no) => {
    const r = f(store)
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
}

const quietly = (p: Promise<unknown>) => p.then(() => {}).catch(() => {})

export const keptFiles: KeptFiles = {
  keep: async (id, uri, room) => {
    const blob = await (await fetch(uri)).blob()
    if (blob.size > room) return false
    await run("readwrite", (s) => s.put(blob, id))
    return true
  },
  open: async (id) => {
    const blob = await run<Blob | undefined>("readonly", (s) => s.get(id))
    return blob ? URL.createObjectURL(blob) : null
  },
  drop: (id) => quietly(run("readwrite", (s) => s.delete(id))),
  list: async () => {
    const [ids, blobs] = await Promise.all([
      run("readonly", (s) => s.getAllKeys()),
      run<Array<Blob>>("readonly", (s) => s.getAll()),
    ])
    return ids.map((id, i) => ({ id: String(id), size: blobs[i]?.size ?? 0 }))
  },
}
