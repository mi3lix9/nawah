import type { TemplateListing, TemplateSort } from "@nawah/contracts"

const PAGE = 30

const rank = ({ status }: TemplateListing) => (status.origin === "nawah" ? 0 : status.origin === "server" ? 1 : 2)
const newest = (a: TemplateListing, b: TemplateListing) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)

/** One page of the gallery: every word of `query` is in the name, the description or the author's name. */
export const browseTemplates = (
  all: ReadonlyArray<TemplateListing>,
  by: {
    readonly query?: string | undefined
    readonly category?: string | undefined
    readonly sort?: TemplateSort | undefined
    readonly cursor?: string | undefined
  },
): { readonly templates: ReadonlyArray<TemplateListing>; readonly next: string | null } => {
  const words = (by.query ?? "").toLowerCase().split(/\s+/).filter(Boolean)
  const found = all
    .filter((template) => {
      if (by.category !== undefined && template.category !== by.category) return false
      const text = `${template.name}\n${template.description}\n${template.author?.name ?? ""}`.toLowerCase()
      return words.every((word) => text.includes(word))
    })
    // Nobody counts stars for Nawah's own and this server's: they come first.
    .sort((a, b) =>
      by.sort === "newest"
        ? newest(a, b) || rank(a) - rank(b)
        : rank(a) - rank(b) || (b.stars ?? -1) - (a.stars ?? -1) || newest(a, b),
    )
  const from = Math.max(0, Math.trunc(Number(by.cursor ?? 0)) || 0)
  return { templates: found.slice(from, from + PAGE), next: found.length > from + PAGE ? String(from + PAGE) : null }
}
