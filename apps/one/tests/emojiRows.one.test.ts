import { expect, test } from "one/test"
import {
  type Cell,
  columnsFor,
  gridRows,
  moveCell,
  rowOf,
  type Section,
} from "../src/features/conversation/composer/emojiRows.ts"

const cells = (n: number): ReadonlyArray<Cell> =>
  Array.from({ length: n }, (_, i) => ({ char: String(i), name: String(i), entry: null }))
const sections: ReadonlyArray<Section> = [
  { id: "recent", label: "Recent", cells: cells(3) },
  { id: "smileys", label: "Smileys", cells: cells(10) },
]
const rows = gridRows(sections, 8)

test("rows: a header, then its cells, counted through the list", () => {
  expect(rows.map((r) => (r.kind === "header" ? r.section.id : [r.start, r.cells.length]))).toEqual([
    "recent",
    [0, 3],
    "smileys",
    [3, 8],
    [11, 2],
  ])
  expect(rowOf(rows, 2)).toBe(1)
  expect(rowOf(rows, 12)).toBe(4)
  expect(rowOf(rows, 13)).toBe(-1)
  // Never narrower than a finger.
  expect([288, 320, 374, 700].map((w) => (w - 12) / columnsFor(w) >= 44)).toEqual([true, true, true, true])
  expect(columnsFor(374)).toBe(8)
})

test("arrows cross sections, keep to short rows, and stop at the ends", () => {
  expect(moveCell(rows, 2, "ArrowRight", false)).toBe(3)
  expect(moveCell(rows, 2, "ArrowRight", true)).toBe(1)
  expect(moveCell(rows, 0, "ArrowLeft", false)).toBe(null)
  expect(moveCell(rows, 1, "ArrowDown", false)).toBe(4)
  expect(moveCell(rows, 9, "ArrowDown", false)).toBe(12)
  expect(moveCell(rows, 9, "ArrowUp", false)).toBe(2)
  expect(moveCell(rows, 12, "ArrowDown", false)).toBe(null)
  expect(moveCell(rows, 5, "Home", false)).toBe(3)
  expect(moveCell(rows, 5, "End", false)).toBe(10)
  expect(moveCell(rows, 5, "a", false)).toBe(null)
})
