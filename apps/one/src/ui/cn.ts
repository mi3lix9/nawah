import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

/** The names of specs/ui/SPEC.md §3: without them tailwind-merge takes `text-name` for a color and drops it. */
const merge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["page", "title", "name", "body", "sub", "meta", "tiny"],
      radius: ["pill", "card", "sheet", "bubble", "control", "tight"],
      spacing: ["hit", "row", "photo", "bar", "column"],
    },
  },
})

/** Joins classes; a later Tailwind class wins over an earlier one. */
export const cn = (...inputs: ReadonlyArray<ClassValue>) => merge(clsx(inputs))
