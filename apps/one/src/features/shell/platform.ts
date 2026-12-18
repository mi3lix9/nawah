// Native side of ./platform.web.ts: no row swipe (a long press opens the row's menu), no keyboard shortcut.

export const useSwipeToEnd = (_enabled: boolean, _onSwipe: () => void, _threshold?: number) => undefined

/** Native has no page origin: the app path is the link. */
export const absoluteHref = (href: string) => href

export const useListShortcut = (_f: () => void) => {}
