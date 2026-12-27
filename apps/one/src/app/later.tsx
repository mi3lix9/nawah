// Code that the first screen doesn't need: it comes when what it draws is first drawn, or before that, once the app has
// nothing else to do. So whoever comes for the first time doesn't wait for every page there is.
import { lazyWithRetry } from "one"
import { type ComponentType, type ReactNode, Suspense, useState } from "react"

const all: Array<() => Promise<unknown>> = []

/** A component that `load` brings. Once it is here it is drawn at once; until then `fallback` stands in its place. */
export const later = <P extends object>(
  load: () => Promise<ComponentType<P>>,
  fallback: ReactNode = null,
): ComponentType<P> => {
  let here: ComponentType<P> | null = null
  let asked: Promise<ComponentType<P>> | null = null
  const get = () =>
    (asked ??= load().then(
      (part) => (here = part),
      (e) => {
        // Offline, or a new version is out: the next one asks again.
        asked = null
        throw e
      },
    ))
  const Lazy = lazyWithRetry(() => get().then((part) => ({ default: part })))
  all.push(get)
  return function Later(props: P) {
    // The same one for as long as it is mounted: another component in its place would forget everything.
    const [Part] = useState<ComponentType<P>>(() => here ?? Lazy)
    return (
      <Suspense fallback={fallback}>
        <Part {...props} />
      </Suspense>
    )
  }
}

/** Brings the rest, one after the other: what isn't here by then opens at once, also offline. */
export const loadTheRest = async () => {
  for (const get of all) await get().catch(() => {})
}
