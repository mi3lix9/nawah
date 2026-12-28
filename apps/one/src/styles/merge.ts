// tailwind-merge with the names of ./theme.css. Without them it reads `text-name` as a color and drops it beside
// `text-muted`, and keeps both of `rounded-lg rounded-card`.
import { extendTailwindMerge } from "tailwind-merge"

export const merge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        "page",
        "title",
        "name",
        "body",
        "sub",
        "meta",
        "tiny",
        "label",
        "head",
        "headsub",
        "aside",
        "heading",
        "choice",
        "emoji",
      ],
      radius: ["pill", "card", "sheet", "bubble", "control", "tight"],
      spacing: ["hit", "row", "photo", "bar"],
      container: ["column"],
      ease: ["snappy", "smooth"],
    },
    classGroups: { duration: [{ duration: ["snappy", "smooth", "fade"] }] },
  },
})
