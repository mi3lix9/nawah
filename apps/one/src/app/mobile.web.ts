import { useSyncExternalStore } from "react"

// A phone-width window (< 768px): one stacked pane at a time, as apps/web.
const query = matchMedia("(max-width: 767px)")
const subscribe = (l: () => void) => (query.addEventListener("change", l), () => query.removeEventListener("change", l))

export const useMobile = () => useSyncExternalStore(subscribe, () => query.matches)
