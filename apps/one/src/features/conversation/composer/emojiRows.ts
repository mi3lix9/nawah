// The emoji panel's list as rows of a fixed height: each section's header, then its emojis, `columns` to a row. Pure.
import type { EmojiSectionId, SetEmoji } from "@nawah/client"

export type SectionId = EmojiSectionId | "recent" | "search"

export interface Cell {
  readonly char: string
  /** Its name, for screen readers. */
  readonly name: string
  /** The set's entry: tones and the key its tone is remembered by. Null for one the set doesn't know. */
  readonly entry: SetEmoji | null
}

export interface Section {
  readonly id: SectionId
  readonly label: string
  readonly cells: ReadonlyArray<Cell>
}

export type GridRow =
  | { readonly kind: "header"; readonly key: string; readonly section: Section }
  /** `start`: the index of its first cell, counted through the whole list. */
  | {
      readonly kind: "cells"
      readonly key: string
      readonly section: Section
      readonly cells: ReadonlyArray<Cell>
      readonly start: number
    }

export const HEADER = 30
export const ROW = 46

export const heightOf = (r: GridRow) => (r.kind === "header" ? HEADER : ROW)

/** As many as fit with room for a finger: 8 on most phones, 6 on the narrowest. */
export const columnsFor = (width: number) => Math.max(5, Math.floor((width - 12) / 44))

export const gridRows = (sections: ReadonlyArray<Section>, columns: number): ReadonlyArray<GridRow> => {
  const rows: Array<GridRow> = []
  let start = 0
  for (const section of sections) {
    rows.push({ kind: "header", key: section.id, section })
    for (let i = 0; i < section.cells.length; i += columns) {
      const cells = section.cells.slice(i, i + columns)
      rows.push({ kind: "cells", key: `${section.id}:${i}`, section, cells, start: start + i })
    }
    start += section.cells.length
  }
  return rows
}

/** The row that holds cell `i`; -1 when there is none. */
export const rowOf = (rows: ReadonlyArray<GridRow>, i: number) =>
  rows.findIndex((r) => r.kind === "cells" && i >= r.start && i < r.start + r.cells.length)

/** Where an arrow (or Home, End) moves from cell `i`; null when the key isn't one or there is nowhere to go. */
export const moveCell = (rows: ReadonlyArray<GridRow>, i: number, key: string, rtl: boolean): number | null => {
  const at = rowOf(rows, i)
  const row = rows[at]
  if (row?.kind !== "cells") return null
  const last = row.start + row.cells.length - 1
  if (key === "Home") return row.start
  if (key === "End") return last
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const next = i + ((key === "ArrowRight") === rtl ? -1 : 1)
    return rowOf(rows, next) < 0 ? null : next
  }
  if (key !== "ArrowUp" && key !== "ArrowDown") return null
  const step = key === "ArrowUp" ? -1 : 1
  for (let n = at + step; rows[n]; n += step) {
    const r = rows[n]!
    if (r.kind === "cells") return r.start + Math.min(i - row.start, r.cells.length - 1)
  }
  return null
}
