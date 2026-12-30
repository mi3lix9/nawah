// On its own: the composer needs it, and must not bring the reporting screens into the first load.
import { intlTag } from "@nawah/ui/i18n"

/** "12 January 2027". */
export const onDay = (at: number) =>
  new Date(at).toLocaleDateString(intlTag(), { day: "numeric", month: "long", year: "numeric" })
