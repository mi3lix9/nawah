// What tokens-check.ts looks for: values written in a component instead of a token (specs/ui/SPEC.md §3 and §4).

interface Rule {
  readonly pattern: RegExp
  readonly use: string
  /** Only in files of this kind; both when left out. */
  readonly only?: "css" | "ts"
  /** The one file that may. */
  readonly except?: RegExp
}

const HUES =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose"
const PAINTS =
  "bg|text|border(?:-[xytrblse])?|ring|ring-offset|inset-ring|fill|stroke|from|via|to|outline|divide|placeholder|caret|accent|decoration|shadow|inset-shadow|drop-shadow"

const NAMED =
  "white|black|gr[ae]y|silver|red|maroon|orange|gold|yellow|green|lime|teal|cyan|blue|navy|purple|magenta|pink|brown"

const RULES: ReadonlyArray<Rule> = [
  {
    // After a quote, a bracket or what comes before a color in CSS, so neither `/#add` in a URL, nor `&#39;`, nor the
    // tag in "write #add".
    pattern:
      /(?<=["'`[(,:_]|[,:]\s|(?:solid|dashed|dotted|\d|px|%)\s)#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi,
    use: "a color token: bg-surface, var(--ink); in native options and canvas, themeColors() of @nawah/ui/theme",
  },
  {
    pattern: new RegExp(`(?<![\\w-])(?:${PAINTS})-(?:(?:${HUES})-\\d{2,3}|black|white)(?![\\w-])`, "g"),
    use: "a color token: bg-danger-fill, text-stage-ink, bg-scrim, text-on-color",
  },
  {
    pattern: /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/g,
    use: "a color token, or color-mix() of two tokens",
  },
  {
    pattern: new RegExp(
      `(?<=(?:color|background|fill|stroke|border|outline|shadow|tint)[\\w-]*["']?\\s*:\\s*["']?[^"';,{}]*)(?<![\\w-])(?:${NAMED})(?![\\w-])`,
      "gi",
    ),
    use: "a color token: var(--ink), var(--on-color), var(--stage)",
  },
  {
    pattern: /(?<![\w-])-?(?:[pm][xytrblse]?|gap(?:-[xy])?|space-[xy])-\[-?\d/g,
    use: "a step of the space scale: p-1 (4), p-2 (8), p-3 (12), p-4 (16), p-5, p-6, p-8, p-10",
  },
  {
    // The scale: 0, the half steps 0.5, 1.5, 2.5 and 3.5, and 1, 2, 3, 4, 5, 6, 8, 10.
    pattern:
      /(?<![\w-])-?(?:[pm][xytrblse]?|gap(?:-[xy])?|space-[xy])-(?!(?:0|0\.5|1|1\.5|2|2\.5|3|3\.5|4|5|6|8|10)(?![\w.]))(?:\d+(?:\.\d+)?|px)(?![\w.\-[/])/g,
    use: "a step of the space scale: 0.5 (2), 1, 1.5 (6), 2, 2.5 (10), 3, 3.5 (14), 4, 5, 6, 8, 10 (40)",
  },
  {
    // 1px and 2px are lines, not sizes.
    pattern:
      /(?<![\w-])-?(?:size|[wh]|min-[wh]|max-[wh]|top|bottom|left|right|start|end|inset(?:-[xy])?|basis|translate-[xy])-\[-?(?![12]px)[\d.]+(?:px|rem|em)\]/g,
    use: "a step: h-4.5 (18), w-8.5 (34), max-w-110 (440); or h-hit, h-row, max-w-column",
  },
  {
    pattern:
      /(?<![\w-])[a-z]+(?:-[a-z]+)*-\[var\(--(?:ink|ink-2|muted|bg|bubble|field|pane|rule|accent|accent-ink|danger|surface-2)\)\]/g,
    use: "the class of that color: text-ink, bg-bg, border-rule",
  },
  {
    pattern: /(?<![\w-])text-(?:xs|sm|base|lg|xl|\dxl)(?![\w-])/g,
    use: "text-tiny, meta, sub, body, name, title or page",
  },
  {
    pattern: /(?<![\w-])rounded(?:-[a-z]{1,2})?-(?:md|lg|xl|2xl|3xl)(?![\w-])/g,
    use: "rounded-pill, card, sheet, bubble, control or tight",
  },
  {
    pattern: /(?<![\w.])(?:fontSize|border\w*Radius)\s*:\s*["'`]?\d/g,
    use: "a class: text-name, rounded-card; or var(--type-name), var(--round-card)",
  },
  {
    pattern: /(?<![\w.])stiffness\s*:/g,
    except: /^src\/motion\//,
    use: "snappy, smooth or bounce of src/motion",
  },
  { pattern: /(?<![\w-])text-accent(?![\w-])/g, use: "text-accent-text: --accent is for fills and borders" },
  {
    pattern: /(?<![\w-])text-\[/g,
    use: "a size (text-page, title, name, body, sub, meta, tiny) or a color (text-ink, text-muted, text-accent-text)",
  },
  {
    pattern: /(?<![\w-])rounded(?:-[a-z]{1,2})?-\[/g,
    use: "rounded-pill, card, sheet, bubble, control or tight",
  },
  {
    pattern: /(?<![\w-])(?:duration|delay)-(?:\d|\[)|(?<![\w.-])\d*\.?\d+ms(?!\w)|(?<![\w.])duration:\s*\d/g,
    use: "spring() of src/motion, or in CSS duration-snappy, duration-smooth, duration-fade (var(--fade-time))",
  },
  { pattern: /(?<![\w.#-])\d*\.?\d+s(?![\w-])/g, only: "css", use: "var(--spring-snappy-time) or var(--fade-time)" },
  {
    pattern: /cubic-bezier\(|(?<![\w-])linear\(|(?<![\w-])ease-(?:linear|in-out|in|out|\[)(?![\w-])/g,
    use: "ease-snappy or ease-smooth (var(--spring-snappy)), or spring() of src/motion",
  },
  {
    pattern: /(?<![\w.])Values\.spring(?!\w)/g,
    except: /^src\/motion\/spring\.ts$/,
    use: "spring(value, to, snappy | smooth | bounce) of src/motion",
  },
  {
    // A browser centers a button's words in its height; Android starts them at the top.
    pattern:
      /"(?=[^"]*(?<![\w-])min-h-hit(?![\w-]))(?=[^"]*(?<![\w-])text-)(?![^"]*(?<![\w-])(?:(?:inline-)?(?:flex|grid)(?![\w-])|gap-|py-|sr-only))[^"]*"/g,
    use: "flex items-center justify-center beside min-h-hit: Android doesn't center words in a taller button",
  },
]

/** Blanks out comments, keeping every line and column. A comment starts after a space, a bracket or `;`, so neither
 *  `https://…` nor `image/*` in a string is one. */
const withoutComments = (source: string) =>
  source.replace(/(?<=^|[\s{}();,>])(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)/g, (c) => c.replace(/[^\n]/g, " "))

export interface Finding {
  readonly line: number
  readonly found: string
  readonly use: string
}

/** Every raw value in one file, in the order of its lines. */
export const findRaw = (path: string, source: string): ReadonlyArray<Finding> => {
  const kind = path.endsWith(".css") ? "css" : "ts"
  const lines = withoutComments(source).split("\n")
  return lines.flatMap((text, i) =>
    RULES.flatMap((rule) =>
      (rule.only !== undefined && rule.only !== kind) || rule.except?.test(path)
        ? []
        : [...text.matchAll(rule.pattern)].map((m) => ({
            line: i + 1,
            // The whole class or value, not only the part that gave it away.
            found: /^[^\s"'`;,]*/.exec(text.slice(m.index))![0] || m[0],
            use: rule.use,
          })),
    ),
  )
}

/** How many raw values each file still has. */
export type Counts = Readonly<Record<string, number>>

/** Compares what is there with what is allowed. `over`: files with more, which must be fixed. `under`: files with
 *  fewer, whose number must go down, so it can't come back up. */
export const compare = (found: Counts, allowed: Counts) => ({
  over: Object.keys(found).filter((f) => found[f]! > (allowed[f] ?? 0)),
  under: Object.keys(allowed).filter((f) => (found[f] ?? 0) < allowed[f]!),
})

/** The allow-list after a clean-up: every number the smaller of the two, and no new file. */
export const lowered = (found: Counts, allowed: Counts): Counts =>
  Object.fromEntries(
    Object.keys(allowed)
      .sort()
      .map((f) => [f, Math.min(found[f] ?? 0, allowed[f]!)] as const)
      .filter(([, n]) => n > 0),
  )
