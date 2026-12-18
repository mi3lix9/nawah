// Files dropped onto the page or pasted (an image from the clipboard) while a conversation is open.
import { MAX_ALBUM } from "@nawah/contracts"
import { useEffect, useRef, useState } from "react"
import { kindOfType } from "@nawah/client"
import type { Picked } from "./picked.ts"

let n = 0
const toPicked = async (f: File): Promise<Picked> => {
  const type = f.type || "application/octet-stream"
  const kind = kindOfType(type)
  const size =
    kind === "image"
      ? await createImageBitmap(f).then(
          (b) => ({ width: b.width, height: b.height }),
          () => ({}),
        )
      : {}
  return {
    key: `drop-${n++}`,
    uri: URL.createObjectURL(f),
    name: f.name || "pasted.png",
    type,
    size: f.size,
    kind,
    ...size,
  }
}

/** Calls `onFiles` with dropped or pasted files; true while files are dragged over the page. */
export const useFileDrop = (enabled: boolean, onFiles: (files: ReadonlyArray<Picked>) => void) => {
  const [over, setOver] = useState(false)
  const cb = useRef(onFiles)
  cb.current = onFiles
  useEffect(() => {
    if (!enabled) return
    const take = (list: FileList | null | undefined) => {
      const files = [...(list ?? [])].slice(0, MAX_ALBUM)
      if (files.length > 0) void Promise.all(files.map(toPicked)).then((p) => cb.current(p))
      return files.length > 0
    }
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false
    let depth = 0
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth++
      setOver(true)
    }
    const leave = () => {
      depth = Math.max(0, depth - 1)
      if (depth === 0) setOver(false)
    }
    const overIt = (e: DragEvent) => hasFiles(e) && e.preventDefault()
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setOver(false)
      take(e.dataTransfer?.files)
    }
    const paste = (e: ClipboardEvent) => {
      if (take(e.clipboardData?.files)) e.preventDefault()
    }
    window.addEventListener("dragenter", enter)
    window.addEventListener("dragleave", leave)
    window.addEventListener("dragover", overIt)
    window.addEventListener("drop", drop)
    document.addEventListener("paste", paste)
    return () => {
      window.removeEventListener("dragenter", enter)
      window.removeEventListener("dragleave", leave)
      window.removeEventListener("dragover", overIt)
      window.removeEventListener("drop", drop)
      document.removeEventListener("paste", paste)
    }
  }, [enabled])
  return over
}
