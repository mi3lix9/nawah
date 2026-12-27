import type { Store } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"

/** The people I chatted with last, newest first: suggestions before anything is typed. */
export const recentPeople = (store: Store, max = 5): ReadonlyArray<PersonWithStatus> =>
  store.home
    .flatMap((r) =>
      r.type === "conversation" && r.conversation.kind === "chat" && r.members.people[0]
        ? [{ p: r.members.people[0], at: r.lastMessage?.createdAt ?? 0 }]
        : [],
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, max)
    .map((x) => x.p)
