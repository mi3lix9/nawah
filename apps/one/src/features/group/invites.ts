// A Group's invite links. One of mine that still works for a while is shown again; a new one is made only when I ask
// for another end or limit, or when there is none.
import type { Invite, InviteCursor, PersonWithStatus } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { useToast } from "../../ui/index.ts"
import { DAY, type InviteOptions, usable, USUAL } from "./inviteRule.ts"

const PART = 30

const make = (session: Session, groupId: string, o: InviteOptions) =>
  session.call("groups.createInvite", { groupId: groupId as never, expiresInMs: o.days * DAY, maxUses: o.uses })

/** The links that work, and the one to send now. */
export const useInvites = (groupId: string, makes: boolean) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const me = store.me?.person.id
  const [list, setList] = useState<ReadonlyArray<Invite>>([])
  const [people, setPeople] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [next, setNext] = useState<InviteCursor | null>(null)
  const [mine, setMine] = useState<Invite | null>(null)
  /** `list`: I may see and stop the links here, but make none. */
  const [state, setState] = useState<"loading" | "ready" | "failed" | "stopped" | "list">("loading")
  const [listFailed, setListFailed] = useState(false)
  const load = (after: InviteCursor | null) =>
    session.call("groups.invites", { groupId: groupId as never, after, limit: PART }).then((page) => {
      setList((l) => (after ? [...l, ...page.invites] : page.invites))
      setPeople((p) => (after ? [...p, ...page.people] : page.people))
      setNext(page.next)
      return page.invites
    })
  const another = (o: InviteOptions) => {
    setState("loading")
    return make(session, groupId, o).then(
      (invite) => {
        setMine(invite)
        setList((l) => [invite, ...l])
        setState("ready")
      },
      () => setState("failed"),
    )
  }
  const start = () => {
    setState("loading")
    setListFailed(false)
    void load(null).then(
      (invites) => {
        if (!makes) return setState("list")
        const one = usable(invites, me, Date.now())
        if (!one) return another(USUAL)
        setMine(one)
        setState("ready")
      },
      // An older server has no list; a link can still be made.
      () => {
        setListFailed(true)
        if (!makes) return setState("list")
        return another(USUAL)
      },
    )
  }
  useEffect(start, [session, groupId, makes])
  return {
    state,
    mine,
    /** The others, whoever made them. */
    others: list.filter((i) => i.code !== mine?.code),
    makerOf: (i: Invite) => people.find((p) => p.person.id === i.createdBy)?.person,
    isMine: (i: Invite) => i.createdBy === me,
    listFailed,
    retry: start,
    change: (o: InviteOptions) => void another(o),
    more: next ? () => void load(next).catch((e: Error) => toast(e.message)) : null,
    stop: (i: Invite) =>
      session.call("groups.stopInvite", { groupId: groupId as never, code: i.code }).then(
        () => {
          setList((l) => l.filter((x) => x.code !== i.code))
          if (i.code === mine?.code) {
            setMine(null)
            setState("stopped")
          }
        },
        (e: Error) => toast(e.message),
      ),
  }
}
