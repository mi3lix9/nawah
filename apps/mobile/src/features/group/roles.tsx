// Group settings' General, Roles and Bans tabs, a member's role chips and actions (SPEC permissions §A): the same
// screens as the web's and apps/one's, drawn with this app's kit. Controls the hierarchy forbids are disabled.
import {
  assignableRoles,
  can,
  canActOn,
  canEditRole,
  type GroupView,
  knownName,
  myTopPosition,
  removeBan,
  removeRole,
  ROLE_COLOR_KEYS,
  ROLE_FLAG_GROUPS,
  roleHex,
  rolesOf,
  rolesOfMember,
  rowTime,
  setBans,
  setMember,
  setRoles,
  upsertRole,
} from "@nawah/client"
import type { ConversationMembers, Permission, Role } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native"
import { GestureDetector, usePanGesture } from "react-native-gesture-handler"
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated"
import { scheduleOnRN } from "react-native-worklets"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { confirmDestructive, tick } from "../../components/feel.ts"
import { Sheet } from "../../components/sheet.tsx"
import { toastError } from "../../components/toast.tsx"
import { Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { radius, useColors } from "../../theme.ts"
import { Divider, Group, Row } from "../settings/ui.tsx"

/** Each role row's height, so a drag knows how many rows it crossed. */
const ROW = 56

// ---- small parts ---------------------------------------------------------------------------------------------

export const RoleDot = ({ role, size = 10 }: { role: Pick<Role, "color">; size?: number }) => {
  const c = useColors()
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: roleHex(role.color) ?? c.ruleStrong,
      }}
    />
  )
}

/** A role on a member's row: dot and name, with an × to take it away when `onRemove`. */
export const RoleChip = ({ role, onRemove }: { role: Pick<Role, "color" | "name">; onRemove?: () => void }) => {
  const c = useColors()
  return (
    <View style={[s.chip, { borderColor: c.rule, backgroundColor: c.bg }]}>
      <RoleDot role={role} size={8} />
      <Text numberOfLines={1} style={[s.chipText, { color: c.ink2 }]}>
        {role.name}
      </Text>
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("perm.removeRole", { name: role.name })}
          hitSlop={8}
          onPress={() => (tick(), onRemove())}
        >
          <Icon name="close" size={11} color={c.muted} />
        </Pressable>
      ) : null}
    </View>
  )
}

/** A setting with a switch at the end: a label over a one-line description. */
const SwitchRow = (p: {
  label: string
  hint?: string
  value: boolean
  disabled?: boolean
  onChange: (v: boolean) => void
}) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: p.value, disabled: p.disabled === true }}
      accessibilityLabel={p.label}
      disabled={p.disabled}
      onPress={() => (tick(), p.onChange(!p.value))}
      style={[s.row, p.disabled && { opacity: 0.55 }]}
    >
      <View style={s.flex}>
        <Text style={[s.label, { color: c.ink }]}>{p.label}</Text>
        {p.hint ? <Text style={[s.sub, { color: c.muted }]}>{p.hint}</Text> : null}
      </View>
      <Switch
        importantForAccessibility="no"
        value={p.value}
        disabled={p.disabled}
        onValueChange={(v) => (tick(), p.onChange(v))}
        trackColor={{ true: c.accent, false: c.ruleStrong }}
        thumbColor={c.bg}
        ios_backgroundColor={c.ruleStrong}
      />
    </Pressable>
  )
}

const Muted = ({ children }: { children: string }) => {
  const c = useColors()
  return <Text style={[s.sub, s.pad, { color: c.muted }]}>{children}</Text>
}

/** A list to pick from, in a bottom sheet: each item a row. */
const PickSheet = (p: {
  open: boolean
  onClose: () => void
  title: string
  items: ReadonlyArray<{ key: string; label: string; danger?: boolean; icon?: Parameters<typeof Icon>[0]["name"] }>
  onPick: (key: string) => void
}) => {
  const c = useColors()
  return (
    <Sheet open={p.open} onClose={p.onClose}>
      <View style={s.sheet}>
        <Text accessibilityRole="header" style={[s.sheetTitle, { color: c.ink }]}>
          {p.title}
        </Text>
        <ScrollView style={{ maxHeight: 420 }}>
          {p.items.map((x) => (
            <Pressable
              key={x.key}
              accessibilityRole="button"
              onPress={() => (p.onClose(), p.onPick(x.key))}
              android_ripple={{ color: c.hover }}
              style={s.sheetRow}
            >
              {x.icon ? <Icon name={x.icon} size={16} color={x.danger ? c.danger : c.muted} /> : null}
              <Text numberOfLines={1} style={[s.label, { color: x.danger ? c.danger : c.ink }]}>
                {x.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Sheet>
  )
}

// ---- actions --------------------------------------------------------------------------------------------------

type Patch = {
  name?: string
  color?: string | null
  permissions?: ReadonlyArray<string>
  mentionable?: boolean
  hoist?: boolean
}

export const useRoleActions = (groupId: string) => {
  const session = useSession()
  const reload = () =>
    session
      .call("roles.list", { groupId: groupId as never })
      .then((roles) => session.update((st) => setRoles(st, groupId, roles)))
  return {
    load: () => reload().catch(() => {}),
    update: (role: Role, patch: Patch) => {
      session.update((st) => upsertRole(st, { ...role, ...patch } as Role))
      return session
        .call("roles.update", { roleId: role.id, ...patch } as never)
        .then((r) => session.update((st) => upsertRole(st, r)))
        .catch((e: Error) => (toastError(e), reload().catch(() => {})))
    },
    move: (role: Role, position: number) =>
      session
        .call("roles.move", { roleId: role.id, position })
        .then((roles) => session.update((st) => setRoles(st, groupId, roles)), toastError),
    create: () =>
      session
        .call("roles.create", {
          groupId: groupId as never,
          name: t("perm.newRole"),
          color: null,
          permissions: [],
          mentionable: false,
          hoist: false,
        })
        .then((r) => (session.update((st) => upsertRole(st, r)), r))
        .catch((e: Error) => (toastError(e), null)),
    remove: (role: Role) =>
      session
        .call("roles.delete", { roleId: role.id })
        .then(() => session.update((st) => removeRole(st, groupId, role.id)), toastError),
    give: (memberId: string, role: Role, on: boolean) =>
      session
        .call(on ? "roles.assign" : "roles.unassign", {
          groupId: groupId as never,
          memberId: memberId as never,
          roleId: role.id,
        })
        .then((m) => session.update((st) => setMember(st, m)), toastError),
  }
}

/** The Group's roles in the store: asked once when a screen needs them (`roles.list`); the session keeps them current. */
export const useRoles = (groupId: string) => {
  const { store } = useSessionState()
  const act = useRoleActions(groupId)
  // "" is a Chat: no roles to load.
  const loaded = groupId === "" || store.roles[groupId] !== undefined
  useEffect(() => {
    if (!loaded) void act.load()
  }, [groupId, loaded])
  return groupId === "" ? [] : rolesOf(store, groupId)
}

// ---- Members: chips and actions -------------------------------------------------------------------------------

/** The chips under a member's name, and a … that opens Add role, Remove from Group and Ban (where I may). */
export const useMemberRoles = (view: GroupView, memberId: string, name: string) => {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const act = useRoleActions(view.group.id)
  const [open, setOpen] = useState(false)
  const member = view.members.find((m) => m.memberId === memberId)
  const held = member ? rolesOfMember(store, view.group.id, member) : []
  const giveable = assignableRoles(store, view.group.id)
  const canGive = new Set(giveable.map((r) => r.id as string))
  const toAdd = giveable.filter((r) => !member?.roleIds.includes(r.id))
  const remove = canActOn(store, view.group.id, memberId, "RemoveMembers")
  const ban = canActOn(store, view.group.id, memberId, "BanMembers")
  const items = [
    ...toAdd.map((r) => ({ key: `role:${r.id}`, label: `${t("perm.addRole")}: ${r.name}`, icon: "shield" as const })),
    ...(remove ? [{ key: "remove", label: t("perm.remove"), icon: "logout" as const }] : []),
    ...(ban ? [{ key: "ban", label: t("perm.ban"), icon: "ban" as const, danger: true }] : []),
  ]
  const pick = (key: string) => {
    if (key === "remove")
      confirmDestructive({
        title: t("perm.remove"),
        body: name,
        action: t("perm.remove"),
        onConfirm: () =>
          void session
            .call("groups.removeMember", { groupId: view.group.id, memberId: memberId as never })
            .catch(toastError),
      })
    else if (key === "ban")
      confirmDestructive({
        title: t("perm.banTitle", { name }),
        body: t("perm.banSub"),
        action: t("perm.ban"),
        onConfirm: () => {
          bannedNames.set(memberId, name)
          void session
            .call("groups.ban", { groupId: view.group.id, memberId: memberId as never, reason: null })
            .catch(toastError)
        },
      })
    else {
      const role = toAdd.find((r) => `role:${r.id}` === key)
      if (role) void act.give(memberId, role, true)
    }
  }
  return {
    chips:
      held.length > 0 ? (
        <View style={s.chips}>
          {held.map((r) => (
            <RoleChip
              key={r.id}
              role={r}
              {...(canGive.has(r.id) ? { onRemove: () => void act.give(memberId, r, false) } : {})}
            />
          ))}
        </View>
      ) : null,
    menu:
      items.length > 0 ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("perm.memberOptions", { name })}
            hitSlop={8}
            onPress={() => (tick(), setOpen(true))}
            style={s.tool}
          >
            <Icon name="more" size={16} color={c.muted} />
          </Pressable>
          <PickSheet open={open} onClose={() => setOpen(false)} title={name} items={items} onPick={pick} />
        </>
      ) : null,
  }
}

// ---- Roles ----------------------------------------------------------------------------------------------------

export const RolesTab = ({ view, members }: { view: GroupView; members: ConversationMembers | null }) => {
  const c = useColors()
  const { store } = useSessionState()
  const groupId = view.group.id
  const roles = useRoles(groupId)
  const act = useRoleActions(groupId)
  const [open, setOpen] = useState<string | null>(null)
  const manage = can(view.myPermissions, "ManageRoles")
  const role = open ? roles.find((r) => r.id === open) : undefined
  if (role) return <RolePage view={view} role={role} members={members} back={() => setOpen(null)} />
  if (roles.length === 0) return <Muted>{t("common.loading")}</Muted>
  const listed = roles.filter((r) => !r.everyone).sort((a, b) => b.position - a.position)
  const everyone = roles.find((r) => r.everyone)
  const top = myTopPosition(store, groupId)
  const count = (r: Role) => view.members.filter((m) => m.roleIds.includes(r.id)).length
  const drop = (index: number, by: number) => {
    let to = Math.max(0, Math.min(listed.length - 1, index + by))
    while (to < index && listed[to]!.position >= top) to++
    if (to !== index) void act.move(listed[index]!, listed[to]!.position)
  }
  return (
    <>
      <View style={s.head}>
        <Text style={[s.sub, s.flex, { color: c.muted }]}>{manage ? t("perm.rolesHint") : t("perm.readOnly")}</Text>
        {manage ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void act.create().then((r) => r && setOpen(r.id))}
            style={[s.primary, { backgroundColor: c.accent }]}
          >
            <Icon name="plus" size={15} color={c.accentInk} />
            <Text style={[s.primaryText, { color: c.accentInk }]}>{t("perm.newRole")}</Text>
          </Pressable>
        ) : null}
      </View>
      <Group>
        {listed.map((r, i) => (
          <View key={r.id}>
            {i > 0 ? <Divider /> : null}
            <RoleRow
              role={r}
              sub={t("perm.roleCount", { count: count(r) })}
              draggable={manage && r.position < top}
              locked={r.position >= top}
              onOpen={() => setOpen(r.id)}
              onDrop={(by) => drop(i, by)}
            />
          </View>
        ))}
        {everyone ? (
          <View>
            {listed.length > 0 ? <Divider /> : null}
            <RoleRow
              role={everyone}
              sub={t("perm.everyoneHint")}
              draggable={false}
              locked={false}
              onOpen={() => setOpen(everyone.id)}
              onDrop={() => {}}
            />
          </View>
        ) : null}
      </Group>
    </>
  )
}

const RoleRow = (p: {
  role: Role
  sub: string
  draggable: boolean
  locked: boolean
  onOpen: () => void
  onDrop: (by: number) => void
}) => {
  const c = useColors()
  const dy = useSharedValue(0)
  const lifted = useSharedValue(0)
  const pan = usePanGesture({
    enabled: p.draggable,
    minDistance: 0,
    onBegin: () => {
      "worklet"
      lifted.value = 1
    },
    onUpdate: (e) => {
      "worklet"
      dy.value = e.translationY
    },
    onFinalize: () => {
      "worklet"
      const by = Math.round(dy.value / ROW)
      dy.value = withSpring(0, { damping: 20, stiffness: 260 })
      lifted.value = 0
      if (by !== 0) scheduleOnRN(p.onDrop, by)
    },
  })
  const moving = useAnimatedStyle(() => ({
    transform: [{ translateY: dy.value }],
    zIndex: lifted.value ? 10 : 0,
    shadowOpacity: lifted.value ? 0.15 : 0,
  }))
  return (
    <Animated.View style={[s.roleRow, { backgroundColor: c.bg, shadowColor: c.ink }, moving]}>
      {p.draggable ? (
        <GestureDetector gesture={pan}>
          <View accessible accessibilityLabel={t("perm.dragRole", { name: p.role.name })} style={s.handle}>
            <Icon name="grip" size={16} color={c.muted} />
          </View>
        </GestureDetector>
      ) : (
        <View style={s.handle} />
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={p.role.name}
        onPress={p.onOpen}
        android_ripple={{ color: c.hover }}
        style={s.roleBody}
      >
        <RoleDot role={p.role} size={12} />
        <View style={s.flex}>
          <Text numberOfLines={1} style={[s.label, { color: roleHex(p.role.color) ?? c.ink }]}>
            {p.role.name}
          </Text>
          <Text numberOfLines={1} style={[s.sub, { color: c.muted }]}>
            {p.sub}
          </Text>
        </View>
        {p.locked && !p.role.everyone ? <Icon name="lock" size={14} color={c.muted} /> : null}
        <Icon name="chevronRight" size={16} color={c.muted} />
      </Pressable>
    </Animated.View>
  )
}

const RolePage = ({
  view,
  role,
  members,
  back,
}: {
  view: GroupView
  role: Role
  members: ConversationMembers | null
  back: () => void
}) => {
  const c = useColors()
  const { store } = useSessionState()
  const groupId = view.group.id
  const act = useRoleActions(groupId)
  const [name, setName] = useState(role.name)
  const [adding, setAdding] = useState(false)
  const manage = can(view.myPermissions, "ManageRoles")
  const editable = manage && canEditRole(store, groupId, role)
  const giveable = assignableRoles(store, groupId).some((r) => r.id === role.id)
  const mine = view.myPermissions
  const holders = view.members.filter((m) => m.roleIds.includes(role.id))
  const others = view.members.filter((m) => !m.roleIds.includes(role.id))
  const nameOf = (id: string) =>
    members?.people.find((p) => p.person.id === id)?.person.displayName ??
    members?.bots.find((b) => b.bot.id === id)?.bot.displayName ??
    t("perm.someone")
  const saveName = () => {
    const n = name.trim()
    if (n && n !== role.name && n.length <= 32) void act.update(role, { name: n })
    else setName(role.name)
  }
  return (
    <Animated.View entering={FadeIn.duration(150)} style={s.page}>
      <View style={s.head}>
        <Pressable accessibilityRole="button" onPress={back} hitSlop={8} style={s.back}>
          <Icon name="back" size={16} color={c.ink2} />
          <Text style={[s.label, { color: c.ink2 }]}>{t("perm.roles")}</Text>
        </Pressable>
        {!editable && !role.everyone ? (
          <Text numberOfLines={2} style={[s.sub, s.flex, { color: c.muted, textAlign: "right" }]}>
            {t("perm.cantEdit")}
          </Text>
        ) : null}
      </View>
      <Group>
        <View style={s.inset}>
          <Text style={[s.label, { color: c.ink }]}>{t("perm.roleName")}</Text>
          <TextInput
            accessibilityLabel={t("perm.roleName")}
            value={role.everyone ? "@everyone" : name}
            editable={editable && !role.everyone}
            maxLength={32}
            onChangeText={setName}
            onBlur={saveName}
            onSubmitEditing={saveName}
            style={[s.input, { color: c.ink, borderColor: c.rule, opacity: editable && !role.everyone ? 1 : 0.6 }]}
          />
          {!role.everyone ? (
            <>
              <Text style={[s.label, { color: c.ink }]}>{t("perm.color")}</Text>
              <View accessibilityRole="radiogroup" accessibilityLabel={t("perm.color")} style={s.swatches}>
                {[null, ...ROLE_COLOR_KEYS].map((key) => {
                  const on = role.color === key || (key === null && roleHex(role.color) === null)
                  return (
                    <Pressable
                      key={key ?? "default"}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on, disabled: !editable }}
                      accessibilityLabel={key ? t(`perm.color.${key}`) : t("perm.colorDefault")}
                      disabled={!editable}
                      onPress={() => (tick(), void act.update(role, { color: key }))}
                      style={[
                        s.swatch,
                        { backgroundColor: key ? roleHex(key)! : c.ruleStrong },
                        on && { borderColor: c.ink, borderWidth: 2 },
                      ]}
                    >
                      {on ? <Icon name="check" size={13} color="#ffffff" /> : null}
                    </Pressable>
                  )
                })}
              </View>
            </>
          ) : null}
        </View>
      </Group>
      {!role.everyone ? (
        <Group>
          <SwitchRow
            label={t("perm.hoist")}
            hint={t("perm.hoistHint")}
            value={role.hoist}
            disabled={!editable}
            onChange={(hoist) => void act.update(role, { hoist })}
          />
          <Divider />
          <SwitchRow
            label={t("perm.mentionable")}
            hint={t("perm.mentionableHint")}
            value={role.mentionable}
            disabled={!editable}
            onChange={(mentionable) => void act.update(role, { mentionable })}
          />
        </Group>
      ) : null}
      {ROLE_FLAG_GROUPS.map((g) => (
        <Group key={g.key} title={t(`perm.group.${g.key}`)}>
          {g.flags.map((flag: Permission, i) => {
            const on = role.permissions.includes(flag)
            return (
              <View key={flag}>
                {i > 0 ? <Divider /> : null}
                <SwitchRow
                  label={t(`perm.flag.${flag}`)}
                  hint={t(`perm.hint.${flag}`)}
                  value={on}
                  // I may only grant what I hold; taking away is fine.
                  disabled={!editable || (!on && !mine.includes(flag))}
                  onChange={(v) =>
                    void act.update(role, {
                      permissions: v ? [...role.permissions, flag] : role.permissions.filter((x) => x !== flag),
                    })
                  }
                />
              </View>
            )
          })}
        </Group>
      ))}
      {!role.everyone ? (
        <Group title={`${t("perm.roleMembers")} · ${holders.length}`}>
          {holders.length === 0 ? <Muted>{t("perm.noRoleMembers")}</Muted> : null}
          {holders.map((m, i) => (
            <View key={m.memberId}>
              {i > 0 ? <Divider /> : null}
              <View style={s.row}>
                <Text numberOfLines={1} style={[s.label, s.flex, { color: c.ink }]}>
                  {nameOf(m.memberId)}
                </Text>
                {giveable ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("perm.removeRole", { name: role.name })}
                    hitSlop={8}
                    onPress={() => void act.give(m.memberId, role, false)}
                    style={s.tool}
                  >
                    <Icon name="close" size={15} color={c.muted} />
                  </Pressable>
                ) : null}
              </View>
            </View>
          ))}
          {giveable && others.length > 0 ? (
            <>
              {holders.length > 0 ? <Divider /> : null}
              <Row icon="plus" accent label={t("perm.addMembers")} chevron={false} onPress={() => setAdding(true)} />
            </>
          ) : null}
        </Group>
      ) : null}
      {editable && !role.everyone ? (
        <Group>
          <Row
            icon="trash"
            danger
            label={t("perm.deleteRole")}
            onPress={() =>
              confirmDestructive({
                title: t("perm.deleteRoleTitle", { name: role.name }),
                body: t("perm.deleteRoleSub"),
                action: t("perm.deleteRole"),
                onConfirm: () => (back(), void act.remove(role)),
              })
            }
          />
        </Group>
      ) : null}
      <PickSheet
        open={adding}
        onClose={() => setAdding(false)}
        title={t("perm.addMembers")}
        items={others.map((m) => ({ key: m.memberId, label: nameOf(m.memberId) }))}
        onPick={(id) => void act.give(id, role, true)}
      />
    </Animated.View>
  )
}

// ---- Add room: Private -----------------------------------------------------------------------------------------

export interface PrivatePick {
  readonly on: boolean
  readonly roleIds: ReadonlyArray<string>
  readonly memberIds: ReadonlyArray<string>
}
export const noPrivate: PrivatePick = { on: false, roleIds: [], memberIds: [] }

/** Off, everyone in the Group sees the room; on, only the roles and members picked here (and Administrators, and me). */
export const PrivatePicker = ({
  view,
  value,
  onChange,
}: {
  view: GroupView
  value: PrivatePick
  onChange: (v: PrivatePick) => void
}) => {
  const c = useColors()
  const { store } = useSessionState()
  const roles = useRoles(view.group.id).filter((r) => !r.everyone)
  const [open, setOpen] = useState(false)
  const name = (id: string) => knownName(store, id) ?? t("perm.someone")
  const items = [
    ...roles
      .filter((r) => !value.roleIds.includes(r.id))
      .map((r) => ({ key: `role:${r.id}`, label: r.name, icon: "shield" as const })),
    ...view.members
      .filter((m) => m.memberId !== view.me.memberId && !value.memberIds.includes(m.memberId))
      .map((m) => ({ key: `member:${m.memberId}`, label: name(m.memberId), icon: "person" as const })),
  ]
  return (
    <View style={[s.private, { borderColor: c.rule }]}>
      <SwitchRow
        label={t("perm.private")}
        hint={t("perm.privateHint")}
        value={value.on}
        onChange={(on) => onChange({ ...value, on })}
      />
      {value.on ? (
        <Animated.View entering={FadeIn.duration(150)} style={s.privateBody}>
          <Text style={[s.sub, { color: c.muted }]}>{t("perm.whoSees")}</Text>
          <View style={s.chips}>
            {value.roleIds.map((id) => {
              const r = roles.find((x) => x.id === id)
              return r ? (
                <RoleChip
                  key={id}
                  role={r}
                  onRemove={() => onChange({ ...value, roleIds: value.roleIds.filter((x) => x !== id) })}
                />
              ) : null
            })}
            {value.memberIds.map((id) => (
              <RoleChip
                key={id}
                role={{ name: name(id), color: null }}
                onRemove={() => onChange({ ...value, memberIds: value.memberIds.filter((x) => x !== id) })}
              />
            ))}
            {items.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => (tick(), setOpen(true))}
                style={[s.chip, { borderColor: c.ruleStrong, borderStyle: "dashed" }]}
              >
                <Icon name="plus" size={12} color={c.accent} />
                <Text style={[s.chipText, { color: c.accent }]}>{t("perm.addTarget")}</Text>
              </Pressable>
            ) : null}
          </View>
        </Animated.View>
      ) : null}
      <PickSheet
        open={open}
        onClose={() => setOpen(false)}
        title={t("perm.addTarget")}
        items={items}
        onPick={(key) => {
          const [kind, ...rest] = key.split(":")
          const id = rest.join(":")
          onChange(
            kind === "role"
              ? { ...value, roleIds: [...value.roleIds, id] }
              : { ...value, memberIds: [...value.memberIds, id] },
          )
        }}
      />
    </View>
  )
}

// ---- Bans and General -----------------------------------------------------------------------------------------

/** Names of members banned from this app, since a banned member is no longer in any list the store holds. */
const bannedNames = new Map<string, string>()

export const BansTab = ({ view }: { view: GroupView }) => {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const groupId = view.group.id
  const bans = store.bans[groupId]
  const [more, setMore] = useState(false)
  const load = (before: number | null) =>
    session.call("groups.bans", { groupId: groupId as never, before, limit: 50 }).then((page) => {
      session.update((st) => setBans(st, groupId, page, before !== null))
      setMore(page.length === 50)
    }, toastError)
  useEffect(() => {
    void load(null)
  }, [groupId])
  const nameOf = (id: string) => bannedNames.get(id) ?? knownName(store, id) ?? t("perm.someone")
  if (!bans) return <Muted>{t("common.loading")}</Muted>
  if (bans.length === 0)
    return (
      <View style={s.empty}>
        <Icon name="ban" size={28} color={c.muted} />
        <Text style={[s.label, { color: c.muted }]}>{t("perm.noBans")}</Text>
      </View>
    )
  const now = Date.now()
  return (
    <>
      <Group>
        {bans.map((b, i) => (
          <View key={b.memberId}>
            {i > 0 ? <Divider /> : null}
            <View style={s.row}>
              <View style={s.flex}>
                <Text numberOfLines={1} style={[s.label, { color: c.ink }]}>
                  {nameOf(b.memberId)}
                </Text>
                <Text numberOfLines={1} style={[s.sub, { color: c.muted }]}>
                  {t("perm.bannedBy", { name: nameOf(b.by), time: rowTime(b.createdAt, now) })}
                  {b.reason ? ` · ${b.reason}` : ""}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  void session
                    .call("groups.unban", { groupId: view.group.id, memberId: b.memberId })
                    .then(() => session.update((st) => removeBan(st, groupId, b.memberId)), toastError)
                }
                style={[s.secondary, { borderColor: c.rule }]}
              >
                <Text style={[s.label, { color: c.ink }]}>{t("perm.unban")}</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </Group>
      {more ? (
        <Pressable accessibilityRole="button" onPress={() => void load(bans.at(-1)!.createdAt)} style={s.more}>
          <Text style={[s.label, { color: c.accent }]}>{t("perm.loadMore")}</Text>
        </Pressable>
      ) : null}
    </>
  )
}

export const GeneralTab = ({ view, members }: { view: GroupView; members: ConversationMembers | null }) => {
  const c = useColors()
  const session = useSession()
  const [picking, setPicking] = useState(false)
  const owner = members?.people.find((p) => p.person.id === view.group.ownerId)
  const mine = (view.group.ownerId as string) === view.me.memberId
  const candidates = (members?.people ?? []).filter((p) => p.person.id !== view.group.ownerId)
  const transfer = (personId: string) => {
    const name = candidates.find((p) => p.person.id === personId)?.person.displayName ?? ""
    confirmDestructive({
      title: t("perm.transferTitle", { name }),
      body: t("perm.transferHint"),
      action: t("perm.transferConfirm"),
      onConfirm: () =>
        void session
          .call("groups.transferOwnership", { groupId: view.group.id, personId: personId as never })
          .then(() => session.call("groups.get", { groupId: view.group.id }))
          .then((v) => session.update((st) => ({ ...st, groups: { ...st.groups, [v.group.id]: v } })), toastError),
    })
  }
  return (
    <>
      <Group title={t("perm.owner")}>
        <View style={s.row}>
          <Text numberOfLines={1} style={[s.label, s.flex, { color: c.ink }]}>
            {owner ? `${owner.person.displayName}  @${owner.person.handle}` : t("common.loading")}
          </Text>
        </View>
      </Group>
      {mine && candidates.length > 0 ? (
        <Group title={t("perm.transfer")} note={t("perm.transferHint")}>
          <Row
            icon="person"
            danger
            label={t("perm.transfer")}
            sub={t("perm.transferSub")}
            onPress={() => setPicking(true)}
          />
        </Group>
      ) : null}
      <PickSheet
        open={picking}
        onClose={() => setPicking(false)}
        title={t("perm.pickOwner")}
        items={candidates.map((p) => ({ key: p.person.id as string, label: p.person.displayName }))}
        onPick={transfer}
      />
    </>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pad: { paddingHorizontal: 16, paddingVertical: 8 },
  page: { gap: 16 },
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  back: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "500" },
  sub: { fontSize: 12, lineHeight: 16 },
  inset: { padding: 16, gap: 10 },
  input: { height: 40, borderWidth: 1, borderRadius: radius, paddingHorizontal: 12, fontSize: 15 },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  swatch: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 6 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 24,
    maxWidth: 160,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 8,
  },
  chipText: { flexShrink: 1, fontSize: 12, fontWeight: "500" },
  tool: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  primary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 32,
    borderRadius: radius - 2,
    paddingHorizontal: 12,
  },
  primaryText: { fontSize: 14, fontWeight: "600" },
  secondary: { height: 32, borderWidth: 1, borderRadius: radius - 2, paddingHorizontal: 12, justifyContent: "center" },
  roleRow: { flexDirection: "row", alignItems: "center", height: ROW },
  handle: { width: 36, height: ROW, alignItems: "center", justifyContent: "center" },
  roleBody: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, height: ROW, paddingEnd: 14 },
  empty: { alignItems: "center", gap: 8, paddingVertical: 40 },
  private: { borderWidth: 1, borderRadius: radius + 2, overflow: "hidden" },
  privateBody: { gap: 8, paddingHorizontal: 14, paddingBottom: 12 },
  more: { alignSelf: "center", paddingVertical: 8 },
  sheet: { paddingHorizontal: 8, paddingBottom: 24, gap: 4 },
  sheetTitle: { fontSize: 16, fontWeight: "600", paddingHorizontal: 12, paddingVertical: 10 },
  sheetRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: radius,
  },
})
