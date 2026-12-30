// Settings › Company Groups: a workspace's Groups besides its main one, for its admins (specs/workspace-groups/SPEC.md
// §2). Who owns each and how many are in it, a new owner, and Delete. Nothing here opens a Group.
import { shownName } from "@nawah/client"
import type { CompanyGroup, Person } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Confirm,
  Empty,
  Failed,
  IconButton,
  Menu,
  Row,
  RowGroup,
  Sheet,
  SkeletonRows,
  useToast,
} from "../../ui/index.ts"
import { useDeleteGroup } from "../group/deleted.ts"
import { memberCount } from "../group/say.ts"
import { GroupAvatar, PersonAvatar } from "../shell/avatars.tsx"
import { Lead, Page, useOffline } from "./pieces.tsx"

type Asked = { readonly what: "owner" | "delete"; readonly of: CompanyGroup }

export const CompanyGroupsPage = () => {
  const session = useSession()
  const { store } = useSessionState()
  const offline = useOffline()
  const toast = useToast()
  const { remove } = useDeleteGroup()
  const [list, setList] = useState<ReadonlyArray<CompanyGroup> | null>(null)
  const [failed, setFailed] = useState(false)
  const [turn, setTurn] = useState(0)
  const [asked, setAsked] = useState<Asked | null>(null)
  // What a sheet says stays while it closes.
  const [last, setLast] = useState<Asked | null>(null)
  const ask = (next: Asked) => {
    setLast(next)
    setAsked(next)
  }
  const again = () => {
    setFailed(false)
    setTurn((n) => n + 1)
  }
  useEffect(() => {
    let live = true
    session.call("server.groups", {}).then(
      (groups) => live && (setList(groups), setFailed(false)),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [session, turn, offline])

  const destroy = ({ group }: CompanyGroup) => {
    // My own goes as it does from its settings, with Undo.
    const gone =
      group.ownerId === store.me?.person.id
        ? remove(group.id)
        : session.call("server.deleteGroup", { groupId: group.id }).then(
            () => toast(t("gs.groupDeleted")),
            (e: Error) => toast(e.message),
          )
    void gone.then(again)
  }
  const rows = (list ?? []).map((g) => ({
    key: g.group.id as string,
    node: (
      <Row
        lead={<GroupAvatar group={g.group} size={40} />}
        label={<bdi>{g.group.name}</bdi>}
        sub={`${t("cg.owner", { name: iso(shownName(g.owner)) })} · ${memberCount(g.people, 0)}`}
        end={
          <Menu
            label={t("cg.options", { name: g.group.name })}
            items={[
              { value: "owner", label: t("cg.changeOwner"), icon: "userCheck" },
              {
                value: "delete",
                label: t("gs.deleteGroup"),
                icon: "trash",
                danger: true,
                separated: true,
              },
            ]}
            onPick={(v) => ask({ what: v as Asked["what"], of: g })}
            trigger={<IconButton label={t("cg.options", { name: g.group.name })} icon="more" disabled={offline} />}
          />
        }
      />
    ),
  }))
  return (
    <>
      <Page
        title={t("set.companyGroups")}
        root
        state={list !== null ? "ready" : failed ? "failed" : "loading"}
        onRetry={again}
        list={rows}
      >
        {list?.length === 0 ? (
          <Empty icon="users" title={t("cg.none")} text={t("cg.noneText")} />
        ) : (
          <Lead>{t("cg.lead")}</Lead>
        )}
      </Page>
      {last ? (
        <>
          <OwnerSheet
            key={last.of.group.id}
            of={last.of}
            open={asked?.what === "owner"}
            onClose={() => setAsked(null)}
            onChanged={(next) => setList((all) => all?.map((x) => (x.group.id === next.group.id ? next : x)) ?? null)}
          />
          <Confirm
            open={asked?.what === "delete"}
            onClose={() => setAsked(null)}
            title={t("gs.deleteGroupTitle", { name: iso(last.of.group.name) })}
            text={t("cg.deleteText")}
            action={t("gs.deleteGroup")}
            icon="trash"
            onConfirm={() => destroy(last.of)}
          />
        </>
      ) : null}
    </>
  )
}

/** Who owns it next: one of the people in it, asked once. */
const OwnerSheet = ({
  of,
  open,
  onClose,
  onChanged,
}: {
  of: CompanyGroup
  open: boolean
  onClose: () => void
  onChanged: (next: CompanyGroup) => void
}) => {
  const session = useSession()
  const toast = useToast()
  const [people, setPeople] = useState<ReadonlyArray<Person> | null>(null)
  const [failed, setFailed] = useState(false)
  const [turn, setTurn] = useState(0)
  const [next, setNext] = useState<Person | null>(null)
  const [sure, setSure] = useState(false)
  const groupId = of.group.id
  useEffect(() => {
    if (!open) return
    let live = true
    setFailed(false)
    session.call("server.groupPeople", { groupId }).then(
      (all) => live && setPeople(all),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [session, groupId, open, turn])
  const others = people?.filter((p) => p.id !== of.group.ownerId) ?? null
  const title = t("cg.pick", { name: iso(of.group.name) })
  const change = () =>
    next &&
    session.call("server.setGroupOwner", { groupId, personId: next.id }).then(
      (changed) => {
        onChanged(changed)
        toast(t("cg.changed", { name: iso(shownName(changed.owner)), group: iso(changed.group.name) }))
        onClose()
      },
      (e: Error) => toast(e.message),
    )
  return (
    <>
      <Sheet open={open} onCancel={onClose} label={title} title={title} className="md:max-w-105">
        <div className="px-3 pb-4">
          {others === null ? (
            failed ? (
              <Failed title={t("cg.peopleFailed")} onRetry={() => setTurn((n) => n + 1)} />
            ) : (
              <SkeletonRows rows={3} photo />
            )
          ) : others.length === 0 ? (
            <Empty icon="users" title={t("cg.alone")} />
          ) : (
            <RowGroup className="bg-field">
              {others.map((p) => (
                <Row
                  key={p.id}
                  lead={<PersonAvatar person={p} size={40} />}
                  label={<bdi>{shownName(p)}</bdi>}
                  sub={iso(`@${p.handle}`)}
                  flat
                  onClick={() => {
                    setNext(p)
                    setSure(true)
                  }}
                />
              ))}
            </RowGroup>
          )}
        </div>
      </Sheet>
      <Confirm
        open={sure}
        onClose={() => setSure(false)}
        title={t("cg.changeTitle", { name: iso(next ? shownName(next) : "") })}
        text={t("cg.changeText", { old: iso(shownName(of.owner)) })}
        action={t("cg.changeOwner")}
        danger={false}
        onConfirm={() => void change()}
      />
    </>
  )
}
