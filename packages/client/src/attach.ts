// State of the attach sheet (mobile bottom sheet, web popover): one reducer both UIs use.
import { MAX_ALBUM } from "@nawah/contracts"

export const ATTACH_TABS = ["gallery", "file", "location", "poll", "todo", "contact", "audio"] as const
export type AttachTab = (typeof ATTACH_TABS)[number]

/** `key` identifies one picked item (a photo's uri, a File's name + size…); what else it holds is the UI's. */
export interface AttachState<T extends { readonly key: string }> {
  readonly tab: AttachTab
  /** In the order they were picked, at most MAX_ALBUM. */
  readonly selected: ReadonlyArray<T>
  /** The mobile sheet dragged to full screen. */
  readonly expanded: boolean
}

export type AttachAction<T extends { readonly key: string }> =
  | { readonly _tag: "Tab"; readonly tab: AttachTab }
  /** Selects the item, or deselects it when it is selected; ignored when MAX_ALBUM are selected. */
  | { readonly _tag: "Toggle"; readonly item: T }
  | { readonly _tag: "Clear" }
  | { readonly _tag: "Expand"; readonly expanded: boolean }

export const attachInitial = <T extends { readonly key: string }>(tab: AttachTab = "gallery"): AttachState<T> => ({
  tab,
  selected: [],
  expanded: false,
})

export const attachReduce = <T extends { readonly key: string }>(
  s: AttachState<T>,
  a: AttachAction<T>,
): AttachState<T> => {
  switch (a._tag) {
    // Photos and files can't go in one message, so a tab starts with nothing picked.
    case "Tab":
      return a.tab === s.tab ? s : { ...s, tab: a.tab, selected: [] }
    case "Toggle":
      return s.selected.some((x) => x.key === a.item.key)
        ? { ...s, selected: s.selected.filter((x) => x.key !== a.item.key) }
        : s.selected.length >= MAX_ALBUM
          ? s
          : { ...s, selected: [...s.selected, a.item] }
    case "Clear":
      return { ...s, selected: [] }
    case "Expand":
      return { ...s, expanded: a.expanded }
  }
}
