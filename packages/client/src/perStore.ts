import type { Store } from "./store.ts"

/** `f` of a store, worked out once for each: a store never changes, a new one takes its place. For what a screen asks for
 *  again in every row of a long list. */
export const perStore = <A>(f: (store: Store) => A): ((store: Store) => A) => {
  const known = new WeakMap<Store, { readonly value: A }>()
  return (store) => {
    const had = known.get(store)
    if (had) return had.value
    const value = f(store)
    known.set(store, { value })
    return value
  }
}
