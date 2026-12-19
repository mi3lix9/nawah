// A room's or Section's Permissions (SPEC permissions §A), as on the web and in apps/one: the roles and members with
// an overwrite here as a strip of chips on top, and for the picked one an Allow / Inherit / Deny control per room flag.
import {
  can,
  canEditRole,
  type GroupView,
  knownName,
  myTopPosition,
  type OverwriteState,
  overwriteState,
  overwritesOf,
  rolesOf,
  setOverwrites,
  topPositionOf,
  withOverwriteState,
} from "@nawah/client"
import { type ConversationMembers, type OverwriteScope, type OverwriteTarget, ROOM_FLAGS } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { tick } from "../../components/feel.ts"
import { Menu, type MenuItem } from "../../components/menu.tsx"
import { toastError } from "../../components/toast.tsx"
import { Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { radius, useColors } from "../../theme.ts"
import { Divider, Group } from "../settings/ui.tsx"
import { RoleDot, useRoles } from "./roles.tsx"

const keyOf = (x: OverwriteTarget) => `${x.kind}:${x.id}`
const parse = (key: string): OverwriteTarget => {
  const [kind, ...rest] = key.split(":")
  return { kind: kind === "member" ? "member" : "role", id: rest.join(":") }
}

const STATES: ReadonlyArray<{ state: OverwriteState; icon: "close" | "minus" | "check"; word: () => string }> = [
  { state: "deny", icon: "close", word: () => t("perm.deny") },
  { state: "inherit", icon: "minus", word: () => t("perm.inherit") },
  { state: "allow", icon: "check", word: () => t("perm.allow") },
]

/** Discord's three-way control: Deny ×, Inherit –, Allow ✓, as one segmented radio group. */
const TriState = (p: {
  label: string
  value: OverwriteState
  disabled: boolean
  onChange: (s: OverwriteState) => void
}) => {
  const c = useColors()
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={p.label} style={[s.tri, { backgroundColor: c.surface2 }]}>
      {STATES.map((x) => {
        const on = x.state === p.value
        const bg = !on ? "transparent" : x.state === "deny" ? c.danger : x.state === "allow" ? c.ok : c.bg
        const ink = !on ? c.muted : x.state === "inherit" ? c.ink : "#ffffff"
        return (
          <Pressable
            key={x.state}
            accessibilityRole="radio"
            accessibilityLabel={x.word()}
            accessibilityState={{ checked: on, disabled: p.disabled }}
            disabled={p.disabled}
            onPress={() => (tick(), p.onChange(x.state))}
            style={[s.triButton, { backgroundColor: bg, opacity: p.disabled ? 0.5 : 1 }]}
          >
            <Icon name={x.icon} size={14} color={ink} />
          </Pressable>
        )
      })}
    </View>
  )
}

export const PermissionsPanel = ({ view, scope }: { view: GroupView; scope: OverwriteScope }) => {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const groupId = view.group.id
  const roles = useRoles(groupId)
  const [picked, setPicked] = useState<string | null>(null)
  const [extra, setExtra] = useState<ReadonlyArray<string>>([])
  const [adding, setAdding] = useState(false)
  const [members, setMembers] = useState<ConversationMembers | null>(null)
  // Names for member targets: the Group's member list (a member may be in no conversation loaded here).
  useEffect(() => {
    session.call("groups.members", { groupId: view.group.id }).then(setMembers, () => {})
  }, [view.group.id])
  useEffect(() => {
    session
      .call("overwrites.get", { scope })
      .then((list) => session.update((st) => setOverwrites(st, scope, list)), toastError)
  }, [scope.kind, scope.id])
  const everyone = roles.find((r) => r.everyone)
  if (!everyone) return <Text style={[s.sub, { color: c.muted, paddingHorizontal: 16 }]}>{t("common.loading")}</Text>
  const rows = overwritesOf(store, scope)
  // @everyone first, then whoever has an overwrite here, then targets just added.
  const targets: Array<string> = []
  const add = (k: string) => {
    if (!targets.includes(k)) targets.push(k)
  }
  add(`role:${everyone.id}`)
  for (const r of [...roles].sort((a, b) => b.position - a.position))
    if (rows.some((o) => o.target.kind === "role" && o.target.id === r.id)) add(`role:${r.id}`)
  for (const o of rows) if (o.target.kind === "member") add(keyOf(o.target))
  for (const k of extra) add(k)
  const current = targets.includes(picked ?? "") ? picked! : targets[0]!
  const top = myTopPosition(store, groupId)
  const manage = can(view.myPermissions, "ManageRoles")
  const nameOf = (k: string) => {
    const x = parse(k)
    if (x.kind === "role") return x.id === everyone.id ? "@everyone" : (roles.find((r) => r.id === x.id)?.name ?? "")
    return (
      members?.people.find((p) => p.person.id === x.id)?.person.displayName ??
      members?.bots.find((b) => b.bot.id === x.id)?.bot.displayName ??
      knownName(store, x.id) ??
      t("perm.someone")
    )
  }
  const editable = (k: string) => {
    if (!manage) return false
    const x = parse(k)
    if (x.kind === "member") return topPositionOf(store, groupId, x.id) < top
    const r = roles.find((y) => y.id === x.id)
    return r ? canEditRole(store, groupId, r) : false
  }
  const choices: Array<MenuItem> = [
    ...roles
      .filter((r) => !r.everyone && !targets.includes(`role:${r.id}`))
      .sort((a, b) => b.position - a.position)
      .map((r, i) => ({ key: `role:${r.id}`, label: r.name, ...(i === 0 ? { heading: t("perm.roles") } : {}) })),
    ...view.members
      .filter((m) => !targets.includes(`member:${m.memberId}`))
      .map((m, i) => ({
        key: `member:${m.memberId}`,
        label: nameOf(`member:${m.memberId}`),
        ...(i === 0 ? { heading: t("gs.members") } : {}),
      })),
  ]
  const row = rows.find((o) => keyOf(o.target) === current)
  const set = (flag: (typeof ROOM_FLAGS)[number], state: OverwriteState) => {
    const target = parse(current)
    const next = withOverwriteState(row, flag, state)
    // Shown at once; the answer replaces the list (a failure reloads it).
    session.update((st) =>
      setOverwrites(st, scope, [
        ...rows.filter((o) => o !== row),
        ...(next.allow.length || next.deny.length ? [{ scope, target, ...next }] : []),
      ] as never),
    )
    session
      .call("overwrites.set", { scope, target, allow: next.allow, deny: next.deny })
      .then((list) => session.update((st) => setOverwrites(st, scope, list)))
      .catch((e: Error) => {
        toastError(e)
        void session
          .call("overwrites.get", { scope })
          .then((list) => session.update((st) => setOverwrites(st, scope, list)))
      })
  }
  return (
    <View style={s.page}>
      <View style={s.head}>
        <Text accessibilityRole="header" style={[s.title, s.flex, { color: c.muted }]}>
          {t("perm.targets")}
        </Text>
        {manage && choices.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("perm.addTarget")}
            hitSlop={8}
            onPress={() => (tick(), setAdding(true))}
            style={s.tool}
          >
            <Icon name="plus" size={16} color={c.accent} />
          </Pressable>
        ) : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.targets}>
        {targets.map((k) => {
          const x = parse(k)
          const role = x.kind === "role" ? roles.find((r) => r.id === x.id) : undefined
          const on = k === current
          return (
            <Pressable
              key={k}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => (tick(), setPicked(k))}
              style={[s.target, { borderColor: on ? c.accent : c.rule, backgroundColor: on ? c.accentSoft : c.bg }]}
            >
              {role ? <RoleDot role={role} /> : <Icon name="person" size={13} color={c.muted} />}
              <Text numberOfLines={1} style={[s.targetText, { color: on ? c.ink : c.ink2 }]}>
                {nameOf(k)}
              </Text>
            </Pressable>
          )
        })}
      </ScrollView>
      <Group title={nameOf(current)} note={t("perm.permsHint")}>
        {ROOM_FLAGS.map((flag, i) => (
          <View key={flag}>
            {i > 0 ? <Divider /> : null}
            <View style={s.row}>
              <View style={s.flex}>
                <Text style={[s.label, { color: c.ink }]}>{t(`perm.flag.${flag}`)}</Text>
                <Text style={[s.sub, { color: c.muted }]}>{t(`perm.hint.${flag}`)}</Text>
              </View>
              <TriState
                label={t(`perm.flag.${flag}`)}
                value={overwriteState(row, flag)}
                disabled={!editable(current)}
                onChange={(st) => set(flag, st)}
              />
            </View>
          </View>
        ))}
      </Group>
      <Menu
        open={adding}
        onClose={() => setAdding(false)}
        title={t("perm.addTarget")}
        items={choices}
        onPick={(k) => (setExtra([...extra, k]), setPicked(k))}
      />
    </View>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  page: { gap: 12 },
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: 4 },
  title: { fontSize: 13, fontWeight: "500" },
  tool: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  targets: { gap: 6, paddingHorizontal: 2 },
  target: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 34,
    maxWidth: 200,
    borderWidth: 1,
    borderRadius: 17,
    paddingHorizontal: 12,
  },
  targetText: { flexShrink: 1, fontSize: 14, fontWeight: "500" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "500" },
  sub: { fontSize: 12, lineHeight: 16 },
  tri: { flexDirection: "row", alignItems: "center", height: 32, borderRadius: radius, padding: 2 },
  triButton: { width: 34, height: 28, borderRadius: radius - 2, alignItems: "center", justifyContent: "center" },
})
