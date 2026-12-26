// How everything pressable answers: down in the same frame, up on the `snappy` spring.

const back = "transition-[transform,background-color,opacity] duration-(--spring-snappy-time) ease-(--spring-snappy)"

/** A button, a chip, a photo: it gives a little under the finger. */
export const press = `${back} active:scale-[0.97] active:duration-0`

/** A row: it tints, and stays where it is. */
export const pressRow = `${back} hover:bg-[color-mix(in_srgb,var(--ink)_5%,transparent)] active:bg-[color-mix(in_srgb,var(--ink)_10%,transparent)] active:duration-0`

/** The ring of a control inside a rounded card, where one outside would be cut. */
export const ringInside = "focus-visible:-outline-offset-2"
