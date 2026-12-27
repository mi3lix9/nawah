// Files dropped or pasted (an image from the clipboard) while a conversation is open. With a Thread beside it, the pane
// under the pointer, or the one with the keyboard, takes them.
import { type RefObject, useEffect, useRef, useState } from "react"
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

interface Taker {
  readonly pane: RefObject<HTMLElement | null>
  /** Asked as the files land: they belong to the conversation that is open then. */
  readonly taker: () => (files: ReadonlyArray<Picked>) => void
  readonly over: (over: boolean) => void
}
/** The conversations on screen that take files, the first drawn first. */
const takers: Array<Taker> = []
const boxOf = (x: Taker) => x.pane.current?.closest("[data-pane]") ?? null
const takerAt = (target: EventTarget | null) =>
  takers.find((x) => target instanceof Node && boxOf(x)?.contains(target)) ??
  takers.find((x) => boxOf(x)?.checkVisibility({ visibilityProperty: true }) && !boxOf(x)?.closest("[inert]"))

let shown: Taker | null = null
const show = (x: Taker | null) => {
  if (x === shown) return
  shown?.over(false)
  shown = x
  x?.over(true)
}
const take = (x: Taker | undefined, list: FileList | null | undefined) => {
  const files = [...(list ?? [])]
  if (!x || files.length === 0) return false
  const give = x.taker()
  void Promise.all(files.map(toPicked)).then(give)
  return true
}

const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false
/** A dialog of something else is open: what is dropped isn't for the conversation behind it. */
const elsewhere = () => document.querySelector("[data-surface]") !== null
let depth = 0
const onEnter = (e: DragEvent) => {
  if (!hasFiles(e) || elsewhere()) return
  depth++
  show(takerAt(e.target) ?? null)
}
const onLeave = () => {
  depth = Math.max(0, depth - 1)
  if (depth === 0) show(null)
}
const onOver = (e: DragEvent) => hasFiles(e) && e.preventDefault()
const onDrop = (e: DragEvent) => {
  if (!hasFiles(e)) return
  e.preventDefault()
  depth = 0
  show(null)
  if (!elsewhere()) take(takerAt(e.target), e.dataTransfer?.files)
}
const onPaste = (e: ClipboardEvent) => {
  if (!elsewhere() && take(takerAt(e.target), e.clipboardData?.files)) e.preventDefault()
}
const listen = (on: boolean) => {
  const f = on ? "addEventListener" : "removeEventListener"
  window[f]("dragenter", onEnter as EventListener)
  window[f]("dragleave", onLeave)
  window[f]("dragover", onOver as EventListener)
  window[f]("drop", onDrop as EventListener)
  // Before the editor's own paste, which takes only text.
  document[f]("paste", onPaste as EventListener, true)
}

/** Calls `onFiles` with files dropped or pasted on the conversation `pane` is in; true while they are dragged over it. */
export const useFileDrop = (
  enabled: boolean,
  pane: RefObject<HTMLElement | null>,
  onFiles: (files: ReadonlyArray<Picked>) => void,
) => {
  const [over, setOver] = useState(false)
  const latest = useRef(onFiles)
  latest.current = onFiles
  useEffect(() => {
    if (!enabled) return
    const mine: Taker = { pane, taker: () => latest.current, over: setOver }
    if (takers.push(mine) === 1) listen(true)
    return () => {
      if (shown === mine) show(null)
      takers.splice(takers.indexOf(mine), 1)
      if (takers.length === 0) listen(false)
    }
  }, [enabled])
  return over
}
