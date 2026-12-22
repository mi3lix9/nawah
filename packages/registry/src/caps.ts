import type { BotTemplatePackage, RejectedTemplate, TemplateIndexEntry } from "@nawah/contracts"

const MAX_PER_OWNER = 100
const MAX_COMMUNITY = 5000
/** GitHub refuses a file of 100 MB, and every server reads the index whole. */
const MAX_INDEX_BYTES = 20 * 1024 * 1024
const MAX_PACKAGES_BYTES = 300 * 1024 * 1024

export interface Listed {
  readonly entry: TemplateIndexEntry
  readonly package: BotTemplatePackage
}

export const jsonBytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value, null, 1))

/** The longest start of a list that fits. */
const fitting = <A>(items: ReadonlyArray<A>, most: number, maxBytes: number): ReadonlyArray<A> => {
  let bytes = 0
  const end = items.findIndex((item, i) => i >= most || (bytes += jsonBytes(item)) > maxBytes)
  return end < 0 ? items : items.slice(0, end)
}

export const capRejected = (rejected: ReadonlyArray<RejectedTemplate>) =>
  fitting(rejected, MAX_COMMUNITY, MAX_INDEX_BYTES)

/** Which community templates there is room for: those with the most stars, and not too many of one owner. */
export const withinCaps = (templates: ReadonlyArray<Listed>): ReadonlySet<Listed> => {
  const owners = new Map<number | null, number>()
  const ofOwners = [...templates]
    .sort(
      (a, b) =>
        (b.entry.stars ?? 0) - (a.entry.stars ?? 0) || (a.entry.repositoryId ?? 0) - (b.entry.repositoryId ?? 0),
    )
    .filter(({ entry: { ownerId } }) => {
      const count = (owners.get(ownerId) ?? 0) + 1
      owners.set(ownerId, count)
      return count <= MAX_PER_OWNER
    })
  const inIndex = fitting(
    ofOwners.map(({ entry }) => entry),
    MAX_COMMUNITY,
    MAX_INDEX_BYTES,
  ).length
  let bytes = 0
  return new Set(ofOwners.slice(0, inIndex).filter((t) => (bytes += jsonBytes(t.package)) <= MAX_PACKAGES_BYTES))
}
