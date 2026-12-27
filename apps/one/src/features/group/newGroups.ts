/** People a Group I just made couldn't take: their own rule lets them join only with a link. Told once, in the Group. */
const skipped = new Map<string, number>()
export const markSkipped = (groupId: string, count: number) => void (count > 0 && skipped.set(groupId, count))
export const skippedIn = (groupId: string) => skipped.get(groupId) ?? 0
