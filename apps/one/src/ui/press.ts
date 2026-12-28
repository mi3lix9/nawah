// How everything pressable answers: down in the same frame, up on the `snappy` spring.

const back = "transition-[transform,background-color,opacity] duration-snappy ease-snappy"

/** A button, a chip, a photo: it gives a little under the finger. */
export const press = `${back} active:scale-[0.97] active:transition-none`

/** What is seen of a button (`group`) that is larger to press than to look at. */
export const pressInside =
  "transition-transform duration-snappy ease-snappy group-active:scale-[0.97] group-active:transition-none"

/** A row: it tints, and stays where it is. */
export const pressRow = `${back} hover:bg-[color-mix(in_srgb,var(--ink)_5%,transparent)] active:bg-[color-mix(in_srgb,var(--ink)_10%,transparent)] active:transition-none`

/** The chosen one of a row or a grid, after its own colors: a mouse that still rests on it doesn't take its color away. */
export const chosenRow = "bg-selected hover:bg-selected"

/** The ring of a control inside a rounded card, where one outside would be cut. */
export const ringInside = "focus-visible:-outline-offset-2"
