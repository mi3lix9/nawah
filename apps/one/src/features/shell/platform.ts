// Native side of ./platform.web.ts: there are no keyboard shortcuts.

/** Native has no page origin: the app path is the link. */
export const absoluteHref = (href: string) => href

export const useListShortcut = (_f: () => void) => {}
export const useFindShortcut = (_open: () => void) => {}
