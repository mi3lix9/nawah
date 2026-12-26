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

const RULES: ReadonlyArray<Rule> = [
  {
    // After a quote, bracket, space or the like, so neither `/#add` in a URL nor `&#39;`.
    pattern: /(?<=["'`[(,:\s_])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi,
    use: "a color token: bg-surface, var(--ink); in native options and canvas, themeColors() of @nawah/ui/theme",
  },
  {
    pattern: new RegExp(`(?<![\\w-])(?:${PAINTS})-(?:(?:${HUES})-\\d{2,3}|black|white)(?![\\w-])`, "g"),
    use: "a color token: bg-danger-fill, text-stage-ink, bg-scrim, text-on-color",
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
