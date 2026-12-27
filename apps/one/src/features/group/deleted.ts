// The Groups I deleted and can still bring back: asked once, and kept in step with what I do here.
import type { DeletedGroup } from "@nawah/contracts"
import { useEffect, useSyncExternalStore } from "react"
import { groupHref, navigate } from "../../app/nav.ts"
import { iso, t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { useToast } from "../../ui/index.ts"

interface Known {
  readonly list: ReadonlyArray<DeletedGroup> | null
  readonly failed: boolean
}
const NOTHING: Known = { list: null, failed: false }
const kept = new WeakMap<Session, Known>()
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
const write = (session: Session, next: Known) => {
  kept.set(session, next)
  for (const f of listeners) f()
}
const read = (session: Session) => kept.get(session) ?? NOTHING

const load = (session: Session) =>
  session.call("groups.deleted", {}).then(
    (list) => write(session, { list, failed: false }),
    () => write(session, { ...read(session), failed: true }),
  )

export const useDeletedGroups = () => {
  const session = useSession()
  const known = useSyncExternalStore(subscribe, () => read(session))
  useEffect(() => void load(session), [session])
  return {
    list: known.list,
    failed: known.failed && known.list === null,
    retry: () => {
      write(session, NOTHING)
      void load(session)
    },
  }
}

/** Groups I am deleting myself, or have: the notice with Undo says so, and nothing else needs to. */
const byMe = new Set<string>()
export const deletedByMe = (groupId: string) => byMe.has(groupId)

export const useDeleteGroup = () => {
  const session = useSession()
  const toast = useToast()
  const fail = (e: Error) => toast(e.message)
  const bringBack = (groupId: string) =>
    session.call("groups.restore", { groupId: groupId as never }).then((group) => {
      byMe.delete(groupId)
      write(session, { list: read(session).list?.filter((d) => d.group.id !== groupId) ?? null, failed: false })
      toast(t("gs.isBack", { name: iso(group.name) }))
      void navigate(groupHref(groupId))
    }, fail)
  return {
    bringBack,
    /** It goes for everyone at once; the shell leaves its page when the server says so. */
    remove: (groupId: string) => {
      byMe.add(groupId)
      return session.call("groups.delete", { groupId: groupId as never }).then(
        (gone) => {
          write(session, { list: [gone, ...(read(session).list ?? [])], failed: false })
          toast(t("gs.groupDeleted"), { label: t("gs.undo"), onClick: () => void bringBack(groupId) })
        },
        (e: Error) => {
          byMe.delete(groupId)
          fail(e)
        },
      )
    },
  }
}
