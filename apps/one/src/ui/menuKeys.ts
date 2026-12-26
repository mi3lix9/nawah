// What a key does in an open menu.
export interface MenuKeyItem {
  readonly label: string
  readonly shortcut?: string
  readonly children?: unknown
}

export type MenuMove =
  | { readonly _tag: "Focus"; readonly index: number }
  | { readonly _tag: "Pick"; readonly index: number }
  | { readonly _tag: "Into"; readonly index: number }
  | { readonly _tag: "Out" }

const KEYS: Readonly<Record<string, string>> = { "⌫": "Backspace", "⌦": "Delete", "↵": "Enter" }

/** `at` is the focused item, -1 for none yet. A single letter runs the item that shows it, else moves to the next one
 *  that starts with it. */
export const menuKey = (
  key: string,
  items: ReadonlyArray<MenuKeyItem>,
  at: number,
  rtl: boolean,
  inside: boolean,
): MenuMove | null => {
  const n = items.length
  if (n === 0) return null
  if (key === "ArrowDown" || key === "ArrowUp") {
    const by = key === "ArrowDown" ? 1 : -1
    return { _tag: "Focus", index: at < 0 ? (by > 0 ? 0 : n - 1) : (at + by + n) % n }
  }
  if (key === "Home") return { _tag: "Focus", index: 0 }
  if (key === "End") return { _tag: "Focus", index: n - 1 }
  if (key === (rtl ? "ArrowLeft" : "ArrowRight")) return items[at]?.children ? { _tag: "Into", index: at } : null
  if (key === (rtl ? "ArrowRight" : "ArrowLeft")) return inside ? { _tag: "Out" } : null
  const run = items.findIndex((i) => i.shortcut && (KEYS[i.shortcut] ?? i.shortcut).toLowerCase() === key.toLowerCase())
  if (run >= 0) return { _tag: items[run]!.children ? "Into" : "Pick", index: run }
  if ([...key].length !== 1 || key === " ") return null
  for (let i = 1; i <= n; i++) {
    const index = (Math.max(at, -1) + i + n) % n
    if (items[index]!.label.toLowerCase().startsWith(key.toLowerCase())) return { _tag: "Focus", index }
  }
  return null
}
