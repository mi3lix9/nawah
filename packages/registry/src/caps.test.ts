import { describe, expect, it } from "@effect/vitest"
import type { BotTemplatePackage } from "@nawah/contracts"
import { type Listed, withinCaps } from "./caps.ts"

const listed = (id: number, ownerId: number, stars: number, padding = 0): Listed => ({
  entry: {
    repository: `o${ownerId}/r${id}`,
    repositoryId: id,
    ownerId,
    path: "",
    commit: "a".repeat(40),
    url: "https://github.com",
    digest: "b".repeat(64),
    name: "x",
    description: "x".repeat(padding),
    category: "x",
    author: null,
    license: "MIT",
    stars,
    updatedAt: 0,
    warnings: [],
    source: "community",
  },
  package: {} as BotTemplatePackage,
})
const ids = (templates: ReadonlyArray<Listed>) => Array.from(withinCaps(templates), ({ entry }) => entry.repositoryId)

describe("withinCaps", () => {
  it("keeps 100 of one owner, those with the most stars", () => {
    const templates = Array.from({ length: 150 }, (_, i) => listed(i, 1, i))
    const kept = ids([listed(999, 2, 0), ...templates])
    expect(kept).toHaveLength(101)
    expect(kept.slice(0, 2)).toEqual([149, 148])
    expect(kept).toContain(999)
  })

  it("keeps 5,000 altogether, and stops before the index is too large", () => {
    expect(ids(Array.from({ length: 5100 }, (_, i) => listed(i, i, 0)))).toHaveLength(5000)
    const large = ids(Array.from({ length: 300 }, (_, i) => listed(i, i, 0, 100_000)))
    expect(large.length).toBeGreaterThan(200)
    expect(large.length).toBeLessThan(210)
  })
})
