// What the web's group update handlers (apps/web/src/app/App.ts) do after a save: refetch the Group into the store.
import type { Session } from "../../session/session.ts"

/** Refetches a Group into the store; a failure keeps what the store has (live events heal it). */
export const reloadGroup = (session: Session, groupId: string) =>
  session
    .call("groups.get", { groupId: groupId as never })
    .then((view) => session.update((s) => ({ ...s, groups: { ...s.groups, [view.group.id]: view } })))
    .catch(() => {})
