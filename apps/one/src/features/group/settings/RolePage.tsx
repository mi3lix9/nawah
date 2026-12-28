// One role: its name and color, who has it, how the Group shows it, and what it allows, each in plain words.
import {
  assignableRoles,
  can,
  canEditRole,
  type GroupView,
  knownMembers,
  mayWith,
  ROLE_COLOR_KEYS,
  roleHex,
  rolesOf,
} from "@nawah/client"
import type { Permission, Role } from "@nawah/contracts"
import { useMemo, useState } from "react"
import { openGroupSettings, replace, groupSettingsHref } from "../../../app/nav.ts"
import { haptic } from "../../../motion/index.ts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import {
  BotTag,
  Button,
  cn,
  Confirm,
  Empty,
  Icon,
  IconButton,
  press,
  Row,
  RowGroup,
  Section,
  Sheet,
  useRadios,
} from "../../../ui/index.ts"
import { MemberFace } from "../MemberFace.tsx"
import { useReadOn } from "../members.ts"
import { useRoleActions } from "../roleActions.ts"
import { useRoleList } from "../useRoles.ts"
import { FLAG_GROUPS, flagWords } from "./flags.ts"
import { Lead, LookOnly, Page, Waiting } from "./Page.tsx"
import { PeoplePick, useMembersById } from "./PeoplePick.tsx"
import { SavedField } from "./SavedField.tsx"
import { RADIOS } from "../../../ui/radio.ts"

export const RolePage = ({ view, roleId }: { view: GroupView; roleId: string }) => {
  const { roles, failed, retry } = useRoleList(view.group.id)
  const role = roles.find((r) => r.id === roleId)
  if (role) return <TheRole key={role.id} view={view} role={role} />
  return (
    <Page title={t("gs.roles")} nested>
      {roles.length === 0 ? (
        <Waiting failed={failed} title={t("gs.rolesFailed")} retry={retry} />
      ) : (
        <Empty
          icon="shield"
          title={t("gs.roleGone")}
          action={<Button onClick={() => openGroupSettings(view.group.id, "roles")}>{t("gs.roles")}</Button>}
        />
      )}
    </Page>
  )
}

const TheRole = ({ view, role }: { view: GroupView; role: Role }) => {
  const { store } = useSessionState()
  const groupId = view.group.id
  const act = useRoleActions(groupId)
  const [deleting, setDeleting] = useState(false)
  const editable = can(view.myPermissions, "ManageRoles") && canEditRole(store, groupId, role)
  const everything = role.permissions.includes("Administrator")
  const withFlag = (r: Role, flag: Permission, on: boolean): Role => {
    const rest = r.permissions.filter((p) => p !== flag)
    return { ...r, permissions: on ? [...rest, flag] : rest }
  }
  const [asked, setAsked] = useState<{ readonly flag: Permission; readonly on: boolean; readonly text: string } | null>(
    null,
  )
  const [asking, setAsking] = useState(false)
  const save = (flag: Permission, on: boolean) => void act.update(role, (r) => withFlag(r, flag, on))
  /** What seeing Rooms, or everything, does to those who have only this role; null: nothing they see changes. */
  const sightOf = (flag: Permission, on: boolean): string | null => {
    const before = rolesOf(store, groupId)
    const after = before.map((r) => (r.id === role.id ? withFlag(r, flag, on) : r))
    const turn = (roleIds: ReadonlyArray<string>) => {
      const [was, is] = [before, after].map((roles) => mayWith(roles, [], { roleIds }, "ViewRoom"))
      return was === is ? null : is
    }
    const held = role.everyone ? [] : [role.id as string]
    const now = flag === "Administrator" ? on : turn(held)
    if (now === null) return null
    const words =
      flag === "Administrator"
        ? t(on ? "gs.sight.adminOn" : "gs.sight.adminOff")
        : role.everyone
          ? t(now ? "gs.sight.everyoneOn" : "gs.sight.everyoneOff")
          : t(now ? "gs.sight.roleOn" : "gs.sight.roleOff")
    return [
      words,
      now ? "" : t("gs.sight.inbox"),
      !owner && turn(view.me.roleIds) === false ? t("gs.sight.meGroup") : "",
    ]
      .filter(Boolean)
      .join(" ")
  }
  const owner = (view.group.ownerId as string) === view.me.memberId
  const toggle = (flag: Permission, on: boolean) => {
    const text = flag === "ViewRoom" || flag === "Administrator" ? sightOf(flag, on) : null
    if (text === null) return save(flag, on)
    setAsked({ flag, on, text })
    setAsking(true)
  }
  /** Closing the Rooms to everyone closes them to me too, unless I can do everything. */
  const locked = (flag: Permission) =>
    editable &&
    role.everyone &&
    flag === "ViewRoom" &&
    role.permissions.includes(flag) &&
    !can(view.myPermissions, "Administrator")
  /** Said once, above; each of the rest is on and stays on. */
  const included = (flag: Permission) => everything && flag !== "Administrator"
  const notMine = (flag: Permission) =>
    editable && !included(flag) && !role.permissions.includes(flag) && !can(view.myPermissions, flag)
  /** A switch for who may change it; for anyone else the answer in a word. */
  const answer = (on: boolean, onToggle: (on: boolean) => void) =>
    editable ? { on, onToggle } : { value: t(on ? "gs.yes" : "gs.no") }
  return (
    <Page title={role.everyone ? t("gs.everyone") : role.name} nested still={!editable}>
      {role.everyone ? <Lead>{t("gs.everyoneLead")}</Lead> : null}
      {editable ? null : can(view.myPermissions, "ManageRoles") ? (
        <Lead>{t("gs.roleAbove")}</Lead>
      ) : (
        <LookOnly view={view} />
      )}
      {role.everyone ? null : (
        <>
          {editable ? (
            <>
              <SavedField
                label={t("gs.name")}
                value={role.name}
                maxLength={32}
                bad={t("gs.roleNameBad")}
                save={(name) => act.update(role, (r) => ({ ...r, name }))}
              />
              <Section title={t("gs.color")}>
                <Colors value={role.color} onPick={(color) => void act.update(role, (r) => ({ ...r, color }))} />
              </Section>
            </>
          ) : null}
          <Holders view={view} role={role} />
          <Section title={t("gs.inTheGroup")}>
            <RowGroup>
              <Row
                icon="users"
                label={t("gs.hoist")}
                sub={t("gs.hoistSub")}
                {...answer(role.hoist, (hoist) => void act.update(role, (r) => ({ ...r, hoist })))}
              />
              <Row
                icon="bell"
                label={t("gs.mentionable")}
                sub={t("gs.mentionableSub")}
                {...answer(role.mentionable, (mentionable) => void act.update(role, (r) => ({ ...r, mentionable })))}
              />
            </RowGroup>
          </Section>
        </>
      )}
      {FLAG_GROUPS.map((g) => (
        <Section
          key={g.key}
          title={t(`gs.flags.${g.key}`)}
          {...(everything && g.key === "general" ? { hint: t("gs.withEverything") } : {})}
        >
          <RowGroup>
            {g.flags
              .filter((f) => !(role.everyone && f === "Administrator"))
              .map((flag) => {
                const { label, sub } = flagWords(flag)
                return (
                  <Row
                    key={flag}
                    label={label}
                    sub={
                      notMine(flag)
                        ? `${sub} ${t("gs.notYours")}`
                        : locked(flag)
                          ? `${sub} ${t("gs.cantCloseAll", { flag: t("perm.flag.Administrator") })}`
                          : sub
                    }
                    {...answer(role.permissions.includes(flag) || included(flag), (on) => toggle(flag, on))}
                    disabled={editable && (included(flag) || notMine(flag) || locked(flag))}
                  />
                )
              })}
          </RowGroup>
        </Section>
      ))}
      {editable && !role.everyone ? (
        <Section>
          <RowGroup>
            <Row icon="trash" tone="danger" label={t("gs.deleteRole")} onClick={() => setDeleting(true)} />
          </RowGroup>
        </Section>
      ) : null}
      <Confirm
        open={deleting}
        onClose={() => setDeleting(false)}
        title={t("gs.deleteRoleTitle")}
        text={t("gs.deleteRoleText")}
        action={t("gs.deleteRole")}
        icon="trash"
        onConfirm={() => {
          void replace(groupSettingsHref(groupId, "roles"))
          void act.remove(role)
        }}
      />
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("gs.sight.title")}
        text={asked?.text ?? ""}
        action={t("gs.sight.do")}
        onConfirm={() => asked && save(asked.flag, asked.on)}
      />
    </Page>
  )
}

const Colors = ({ value, onPick }: { value: string | null; onPick: (key: string | null) => void }) => {
  const keys = ["none", ...ROLE_COLOR_KEYS] as const
  const now = roleHex(value) === null ? "none" : value!
  const radio = useRadios(keys, now, (k) => {
    haptic("select")
    onPick(k === "none" ? null : k)
  })
  return (
    <div role={RADIOS} aria-label={t("gs.color")} className="flex flex-wrap px-1">
      {keys.map((k, i) => (
        <button
          key={k}
          {...radio(i)}
          aria-label={k === "none" ? t("perm.colorDefault") : t(`perm.color.${k}`)}
          className={cn("flex h-hit w-hit items-center justify-center rounded-pill", press)}
        >
          <span
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-pill text-on-color",
              k === now && "ring-2 ring-ink ring-offset-2 ring-offset-bg",
            )}
            style={{ background: k === "none" ? "var(--control)" : roleHex(k)! }}
          >
            {k === now ? <Icon name="check" size={16} /> : null}
          </span>
        </button>
      ))}
    </div>
  )
}

const PART = 8

/** Who has the role, a few at a time, and giving it to more people. */
const Holders = ({ view, role }: { view: GroupView; role: Role }) => {
  const { store } = useSessionState()
  const act = useRoleActions(view.group.id)
  const [shown, setShown] = useState(PART)
  const [giving, setGiving] = useState(false)
  const giveable = assignableRoles(store, view.group.id).some((r) => r.id === role.id)
  const ids = useMemo(
    () =>
      new Set(
        knownMembers(store, view.group.id).flatMap((m) => (m.roleIds.includes(role.id) ? [m.memberId as string] : [])),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view.members, store.pageMembers[view.group.id], role.id],
  )
  // A capped Group's members come a part at a time, so its holders do too.
  const further = useReadOn(view)
  const { rows, loading } = useMembersById(view, [...ids])
  if (!giveable && ids.size === 0 && !further) return null
  return (
    <Section title={t("gs.whoHas")}>
      <RowGroup>
        {loading && ids.size > rows.length ? <Row label={t("common.loading")} /> : null}
        {rows.slice(0, shown).map((m) => (
          <Row
            key={m.id}
            lead={<MemberFace m={m} size={36} plain />}
            label={<bdi>{m.name}</bdi>}
            {...(m.kind === "bot" ? { tag: <BotTag /> } : {})}
            {...(giveable
              ? {
                  end: (
                    <IconButton
                      label={t("gs.takeAway", { name: m.name })}
                      icon="close"
                      onClick={() => void act.give(m.id, role, false)}
                    />
                  ),
                }
              : {})}
          />
        ))}
        {rows.length > shown ? (
          <Row
            tone="accent"
            label={t("gs.showAll", { count: Math.min(PART * 5, rows.length - shown) })}
            onClick={() => setShown(shown + PART * 5)}
          />
        ) : null}
        {rows.length <= shown && further ? (
          <Row
            tone="accent"
            label={t(further.busy ? "gs.looking" : "gs.lookOn", { count: further.read })}
            disabled={further.busy}
            onClick={further.more}
          />
        ) : null}
        {giveable ? <Row icon="plus" tone="accent" label={t("gs.giveRole")} onClick={() => setGiving(true)} /> : null}
      </RowGroup>
      <Sheet
        open={giving}
        onCancel={() => setGiving(false)}
        label={t("gs.giveRole")}
        title={t("gs.giveRole")}
        className="md:max-w-105"
        foot={
          <Button variant="main" wide onClick={() => setGiving(false)}>
            {t("gs.done")}
          </Button>
        }
      >
        <div className="px-3">
          <PeoplePick
            view={view}
            picked={(_, id) => ids.has(id)}
            onToggle={(_, id, on) => void act.give(id, role, on)}
          />
        </div>
      </Sheet>
    </Section>
  )
}
