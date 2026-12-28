// Group settings › Roles: every role, the highest first, in an order arrows change; and making a new one.
import { can, canEditRole, type GroupView, isCapped, myTopPosition } from "@nawah/client"
import type { Permission, Role } from "@nawah/contracts"
import { useMemo, useState } from "react"
import { groupSettingsHref, openGroupSettings } from "../../../app/nav.ts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, Choice, Field, Icon, Row, RowGroup, Section, Sheet } from "../../../ui/index.ts"
import { useRoleActions } from "../roleActions.ts"
import { RoleDot, roleInk } from "../RoleDot.tsx"
import { useRoleList } from "../useRoles.ts"
import { Moves } from "./Moves.tsx"
import { Lead, LookOnly, Page, Waiting } from "./Page.tsx"

/** What a new role may start with. */
const STARTS = {
  just: [],
  helper: ["ManageMessages", "ManageThreads", "PinMessages", "RemoveMembers"],
  admin: ["Administrator"],
} as const satisfies Record<string, ReadonlyArray<Permission>>
type Start = keyof typeof STARTS

const roleCount = (n: number) => (n === 0 ? t("gs.nobodyHas") : t("gs.count", { count: n }))

export const RolesPage = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  const groupId = view.group.id
  const { roles, failed, retry } = useRoleList(groupId)
  const act = useRoleActions(groupId)
  const [ordering, setOrdering] = useState(false)
  const [making, setMaking] = useState(false)
  // A capped Group's list leaves people out: no number then, rather than a wrong one.
  const counts = useMemo(() => {
    if (isCapped(view)) return null
    const n = new Map<string, number>()
    for (const m of view.members) for (const r of m.roleIds) n.set(r, (n.get(r) ?? 0) + 1)
    return n
  }, [view])
  const manage = can(view.myPermissions, "ManageRoles")
  const top = myTopPosition(store, groupId)
  const listed = roles.filter((r) => !r.everyone).sort((a, b) => b.position - a.position)
  const mine = listed.filter((r) => r.position < top)
  /** One step past a neighbour that is below me too. */
  const step = (r: Role, by: -1 | 1) => {
    const to = listed[listed.indexOf(r) + by]
    return to && canEditRole(store, groupId, r) && canEditRole(store, groupId, to)
      ? () => void act.move(r, to.position)
      : null
  }
  return (
    <Page
      title={t("gs.roles")}
      end={
        manage && roles.length > 0 ? (
          <Button variant="main" className="text-choice max-[359px]:px-3" onClick={() => setMaking(true)}>
            <Icon name="plus" size={18} />
            {t("gs.newRole")}
          </Button>
        ) : null
      }
    >
      <Lead>{t("gs.rolesLead")}</Lead>
      {manage ? null : <LookOnly view={view} />}
      {roles.length === 0 ? (
        <Waiting failed={failed} title={t("gs.rolesFailed")} retry={retry} />
      ) : (
        <RowGroup>
          {listed.map((r) => (
            <Row
              key={r.id}
              lead={<RoleDot role={r} />}
              label={<bdi style={r.color ? { color: roleInk(r) } : {}}>{r.name}</bdi>}
              {...(counts ? { sub: roleCount(counts.get(r.id) ?? 0) } : {})}
              {...(ordering
                ? { end: <Moves name={r.name} up={step(r, -1)} down={step(r, 1)} /> }
                : { href: groupSettingsHref(groupId, "roles", r.id) })}
            />
          ))}
          <Row
            icon="users"
            label={t("gs.everyone")}
            sub={t("gs.everyoneSub")}
            {...(ordering ? {} : { href: groupSettingsHref(groupId, "roles", roles.find((r) => r.everyone)!.id) })}
          />
        </RowGroup>
      )}
      {manage && mine.length > 1 ? (
        <Button wide className="mt-1" onClick={() => setOrdering(!ordering)}>
          {t(ordering ? "gs.done" : "gs.changeOrder")}
        </Button>
      ) : null}
      <NewRole view={view} open={making} onClose={() => setMaking(false)} />
    </Page>
  )
}

const NewRole = ({ view, open, onClose }: { view: GroupView; open: boolean; onClose: () => void }) => {
  const act = useRoleActions(view.group.id)
  const [name, setName] = useState("")
  const [start, setStart] = useState<Start>("just")
  const [bad, setBad] = useState(false)
  const [busy, setBusy] = useState(false)
  /** I can only give what I have. */
  const has = (s: Start) => STARTS[s].every((p) => can(view.myPermissions, p))
  const starts = (["just", "helper", "admin"] as const).filter(has)
  const create = () => {
    if (busy) return
    if (name.trim() === "") return setBad(true)
    setBusy(true)
    void act.create(name.trim(), STARTS[start]).then((r) => {
      setBusy(false)
      if (r === null) return
      setName("")
      setStart("just")
      onClose()
      openGroupSettings(view.group.id, "roles", r.id)
    })
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("gs.newRole")}
      title={t("gs.newRole")}
      className="md:max-w-105"
      foot={
        <Button variant="main" wide busy={busy} onClick={create}>
          {t("gs.createRole")}
        </Button>
      }
    >
      <form
        className="flex flex-col gap-1 px-3 pb-2"
        onSubmit={(e) => {
          e.preventDefault()
          create()
        }}
      >
        <Field
          label={t("gs.name")}
          placeholder={t("gs.roleHint")}
          maxLength={32}
          autoFocus
          value={name}
          error={bad ? t("gs.roleNameBad") : null}
          onChange={(v) => {
            setBad(false)
            setName(v)
          }}
        />
        <Section title={t("gs.startWith")} hint={starts.length < 3 ? t("gs.startNeeds") : t("gs.changeLater")}>
          <Choice
            className="bg-field"
            label={t("gs.startWith")}
            value={start}
            onPick={setStart}
            options={starts.map((s) => ({
              value: s,
              label: t(s === "just" ? "gs.startJust" : s === "helper" ? "gs.startHelper" : "gs.startAdmin"),
              sub: t(s === "just" ? "gs.startJustSub" : s === "helper" ? "gs.startHelperSub" : "gs.startAdminSub"),
            }))}
          />
        </Section>
      </form>
    </Sheet>
  )
}
