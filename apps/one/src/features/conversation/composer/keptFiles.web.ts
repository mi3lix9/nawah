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

// Private mode or a full disk: the file then lasts until the page closes.
const quietly = (p: Promise<unknown>) => p.then(() => {}).catch(() => {})

export const keptFiles: KeptFiles = {
  keep: (id, uri) =>
    quietly(
      fetch(uri)
        .then((r) => r.blob())
        .then((b) => run("readwrite", (s) => s.put(b, id))),
    ),
  open: async (id) => {
    const blob = await run<Blob | undefined>("readonly", (s) => s.get(id))
    return blob ? URL.createObjectURL(blob) : null
  },
  drop: (id) => quietly(run("readwrite", (s) => s.delete(id))),
}
