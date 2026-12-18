// Picked and recorded files, held outside the Model (a File isn't data the Model can encode): Commands keep them here
// by key, and the Model refers to them by that key until they are uploaded. Lives as long as the page.
const kept = new Map<string, File>()
let next = 0

/** Keeps `file` and answers its key. */
export const keepFile = (file: File): string => {
  const key = `f${++next}:${file.name}:${file.size}:${file.lastModified}`
  kept.set(key, file)
  return key
}

/** Forgets the files and frees their preview URLs (a blank url has none). */
export const releaseFiles = (items: ReadonlyArray<{ readonly key: string; readonly url: string }>) => {
  for (const { key, url } of items) {
    kept.delete(key)
    if (url !== "") URL.revokeObjectURL(url)
  }
}

export const fileOf = (key: string): File | undefined => kept.get(key)
