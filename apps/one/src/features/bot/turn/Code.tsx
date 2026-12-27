// What a Bot will run or write, exactly: left to right, every line whole. On the web a long one scrolls in its box, also
// from the keyboard; the apps show all of it, since One doesn't say there that a text goes on.
import { cn } from "../../../ui/index.ts"

export const codeBox = "rounded-control bg-[color-mix(in_srgb,var(--ink)_6%,transparent)] px-3 py-2.5"
const web = process.env.ONE_PLATFORM === "web"

export const Code = ({ text, label }: { text: string; label: string }) => (
  <pre
    dir="ltr"
    role="region"
    aria-label={label}
    {...(web ? { tabIndex: 0 } : {})}
    className={cn(
      codeBox,
      "m-0 text-left! font-mono text-meta whitespace-pre-wrap text-ink select-text wrap-anywhere",
      web && "max-h-60 overflow-auto",
    )}
  >
    {text}
  </pre>
)
