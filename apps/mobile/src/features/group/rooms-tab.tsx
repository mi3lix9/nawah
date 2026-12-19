import { can, type GroupView, isRoomName, roomNameInput } from "@nawah/client"
import { router } from "expo-router"
import { useState } from "react"
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated"
import { useSession } from "../../bridge/provider.tsx"
import { confirmDestructive, tick } from "../../components/feel.ts"
import { toastError } from "../../components/toast.tsx"
import { Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { radius, useColors } from "../../theme.ts"
import { Divider, Row } from "../settings/ui.tsx"
import { endOf, roomBuckets, stepPosition } from "./logic.ts"

type RoomRow = GroupView["rooms"][number]
const MOTION = {
  entering: FadeIn.duration(180),
  exiting: FadeOut.duration(140),
  layout: LinearTransition.duration(200),
}

/** A small square icon button: Save, Cancel, Delete, Edit. */
const Tool = (p: {
  label: string
  icon: Parameters<typeof Icon>[0]["name"]
  onPress: () => void
  tone?: "accent" | "danger"
  disabled?: boolean
}) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.label}
      disabled={p.disabled}
      hitSlop={6}
      onPress={p.onPress}
      style={({ pressed }) => [s.tool, pressed && { backgroundColor: c.hover }, p.disabled && { opacity: 0.4 }]}
    >
      <Icon name={p.icon} size={18} color={p.tone === "accent" ? c.accent : p.tone === "danger" ? c.danger : c.muted} />
    </Pressable>
  )
}

/** One text box in the Rooms tab's inline edits. */
const Input = (p: React.ComponentProps<typeof TextInput> & { label: string }) => {
  const c = useColors()
  return (
    <TextInput
      accessibilityLabel={p.label}
      placeholder={p.label}
      placeholderTextColor={c.muted}
      autoCorrect={false}
      {...p}
      style={[s.input, { borderColor: c.ruleStrong, color: c.ink, backgroundColor: c.bg }, p.style]}
    />
  )
}

/** A chip in a room's open action strip. */
const Action = (p: {
  label: string
  icon?: Parameters<typeof Icon>[0]["name"]
  onPress: () => void
  danger?: boolean
}) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={p.onPress}
      style={({ pressed }) => [
        s.action,
        { backgroundColor: p.danger ? c.dangerSoft : c.surface2 },
        pressed && { opacity: 0.7 },
      ]}
    >
      {p.icon ? <Icon name={p.icon} size={14} color={p.danger ? c.danger : c.ink2} /> : null}
      <Text style={[s.actionText, { color: p.danger ? c.danger : c.ink }]}>{p.label}</Text>
    </Pressable>
  )
}

/**
 * Rooms by Section, in sidebar order. Anyone opens a room; owner and admins tap a room for its actions (edit name and
 * topic, move up or down, move to a Section, delete), rename or delete a Section, and add rooms and Sections.
 */
export const RoomsTab = ({ view, canEdit }: { view: GroupView; canEdit: boolean }) => {
  const c = useColors()
  const session = useSession()
  const groupId = view.group.id
  // ManageRoles sets a room's or Section's Permissions, even without ManageRooms.
  const manageRoles = can(view.myPermissions, "ManageRoles")
  const expands = canEdit || manageRoles
  const permissions = (kind: "room" | "section", scope: string) =>
    router.push(`/g/${groupId}/permissions?kind=${kind}&scope=${scope}` as never)
  const [open, setOpen] = useState<string | null>(null)
  const [roomEdit, setRoomEdit] = useState<{ id: string; name: string; topic: string } | null>(null)
  const [sectionEdit, setSectionEdit] = useState<{ id: string; name: string } | null>(null)
  const [newSection, setNewSection] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = (f: () => Promise<unknown>, after?: () => void) => {
    if (busy) return
    setBusy(true)
    f().then(
      () => (setBusy(false), after?.()),
      (e) => (setBusy(false), toastError(e)),
    )
  }
  const move = (r: RoomRow, sectionId: string | null, position: number) =>
    run(() => session.call("groups.moveRoom", { roomId: r.room.id, sectionId: sectionId as never, position }))
  const sectionsBy = [...view.sections].sort((a, b) => a.position - b.position)
  const buckets = roomBuckets(view, canEdit)

  const roomRow = (r: RoomRow, siblings: ReadonlyArray<RoomRow>, i: number) => {
    if (roomEdit?.id === r.room.id) {
      const name = roomEdit.name
      const unchanged = name === r.room.name && roomEdit.topic.trim() === (r.room.topic ?? "")
      return (
        <View style={s.edit}>
          <Input
            label={t("gs.roomName")}
            autoFocus
            autoCapitalize="none"
            maxLength={40}
            value={name}
            onChangeText={(v) => setRoomEdit({ ...roomEdit, name: roomNameInput(v) })}
            style={s.ltr}
          />
          <Input
            label={t("gs.roomTopic")}
            maxLength={250}
            value={roomEdit.topic}
            onChangeText={(topic) => setRoomEdit({ ...roomEdit, topic })}
          />
          <View style={s.tools}>
            <Tool label={t("common.cancel")} icon="close" onPress={() => setRoomEdit(null)} />
            <Tool
              label={t("common.save")}
              icon="check"
              tone="accent"
              disabled={busy || unchanged || !isRoomName(name)}
              onPress={() =>
                run(
                  () =>
                    session.call("groups.updateRoom", {
                      roomId: r.room.id,
                      name: name.trim() as never,
                      topic: (roomEdit.topic.trim() || null) as never,
                    }),
                  () => setRoomEdit(null),
                )
              }
            />
          </View>
        </View>
      )
    }
    const up = stepPosition(siblings, i, -1)
    const down = stepPosition(siblings, i, 1)
    const isOpen = open === r.room.id
    const openRoom = () => router.push(`/g/${groupId}/r/${r.room.id}`)
    return (
      <>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={expands ? t("gs.roomOptions", { name: r.room.name }) : `#${r.room.name}`}
          accessibilityState={expands ? { expanded: isOpen } : undefined}
          onPress={expands ? () => (tick(), setOpen(isOpen ? null : r.room.id)) : openRoom}
          android_ripple={{ color: c.hover }}
          style={({ pressed }) => [s.room, (pressed || isOpen) && { backgroundColor: c.hover }]}
        >
          <Icon name="hash" size={16} color={c.muted} />
          <View style={s.flex}>
            <Text numberOfLines={1} style={[s.roomName, { color: c.ink }]}>
              {r.room.name}
            </Text>
            {r.room.topic ? (
              <Text numberOfLines={1} style={[s.topic, { color: c.muted }]}>
                {r.room.topic}
              </Text>
            ) : null}
          </View>
          <Icon name={expands ? (isOpen ? "chevronUp" : "chevronDown") : "chevronRight"} size={14} color={c.muted} />
        </Pressable>
        {isOpen ? (
          <Animated.View {...MOTION} style={s.actions}>
            <Action label={t("gs.openRoom")} icon="chat" onPress={openRoom} />
            {manageRoles ? (
              <Action
                label={t("perm.tab.permissions")}
                icon="shield"
                onPress={() => (setOpen(null), permissions("room", r.room.id))}
              />
            ) : null}
            {canEdit ? (
              <>
                <Action
                  label={t("gs.editRoom")}
                  icon="edit"
                  onPress={() => (
                    setOpen(null),
                    setRoomEdit({ id: r.room.id, name: r.room.name, topic: r.room.topic ?? "" })
                  )}
                />
                {up !== null ? (
                  <Action label={t("gs.moveUp")} icon="chevronUp" onPress={() => move(r, r.room.sectionId, up)} />
                ) : null}
                {down !== null ? (
                  <Action label={t("gs.moveDown")} icon="chevronDown" onPress={() => move(r, r.room.sectionId, down)} />
                ) : null}
                {[
                  ...(r.room.sectionId !== null ? [{ id: null as string | null, name: t("gs.noSection") }] : []),
                  ...sectionsBy
                    .filter((x) => x.id !== r.room.sectionId)
                    .map((x) => ({ id: x.id as string, name: x.name })),
                ].map((x) => (
                  <Action
                    key={x.id ?? "none"}
                    label={t("gs.moveTo", { name: x.name })}
                    onPress={() => (setOpen(null), move(r, x.id, endOf(view, x.id)))}
                  />
                ))}
                {/* A Group always keeps one room. */}
                {view.rooms.length > 1 ? (
                  <Action
                    label={t("gs.deleteRoom")}
                    icon="trash"
                    danger
                    onPress={() =>
                      confirmDestructive({
                        title: t("gs.deleteRoom"),
                        body: t("gs.deleteRoomBody", { name: r.room.name }),
                        action: t("select.delete"),
                        onConfirm: () =>
                          run(
                            () => session.call("groups.deleteRoom", { roomId: r.room.id }),
                            () => setOpen(null),
                          ),
                      })
                    }
                  />
                ) : null}
              </>
            ) : null}
          </Animated.View>
        ) : null}
      </>
    )
  }

  const header = (id: string | null, name: string | null, count: number) => {
    if (id !== null && sectionEdit?.id === id) {
      const trimmed = sectionEdit.name.trim()
      return (
        <View style={[s.header, s.sectionEdit]}>
          <Input
            label={t("gs.sectionName")}
            autoFocus
            maxLength={40}
            value={sectionEdit.name}
            onChangeText={(v) => setSectionEdit({ id, name: v })}
            style={s.flex}
          />
          <Tool
            label={t("gs.deleteSection")}
            icon="trash"
            tone="danger"
            onPress={() =>
              confirmDestructive({
                title: t("gs.deleteSection"),
                body: t("gs.deleteSectionHint"),
                action: t("select.delete"),
                onConfirm: () =>
                  run(
                    () => session.call("groups.deleteSection", { sectionId: id as never }),
                    () => setSectionEdit(null),
                  ),
              })
            }
          />
          <Tool label={t("common.cancel")} icon="close" onPress={() => setSectionEdit(null)} />
          <Tool
            label={t("common.save")}
            icon="check"
            tone="accent"
            disabled={busy || trimmed === "" || trimmed === name}
            onPress={() =>
              run(
                () => session.call("groups.updateSection", { sectionId: id as never, name: trimmed as never }),
                () => setSectionEdit(null),
              )
            }
          />
        </View>
      )
    }
    if (name === null) return null
    return (
      <View style={s.header}>
        <Text accessibilityRole="header" numberOfLines={1} style={[s.title, { color: c.muted }]}>
          {`${name} · ${count}`}
        </Text>
        {manageRoles && id !== null ? (
          <Tool
            label={`${t("perm.tab.permissions")} · ${name}`}
            icon="shield"
            onPress={() => permissions("section", id)}
          />
        ) : null}
        {canEdit && id !== null ? (
          <Tool label={t("gs.editSection", { name })} icon="edit" onPress={() => setSectionEdit({ id, name })} />
        ) : null}
      </View>
    )
  }

  const card = [s.card, { backgroundColor: c.bg, borderColor: c.rule }]
  return (
    <>
      {buckets.map(({ section, rooms }) => (
        <Animated.View key={section.id ?? "none"} {...MOTION} accessibilityLabel={section.name ?? t("gs.rooms")}>
          {header(section.id, section.name, rooms.length)}
          <View style={card}>
            {rooms.length === 0 ? (
              <Text style={[s.topic, s.empty, { color: c.muted }]}>{t("gs.emptySection")}</Text>
            ) : (
              rooms.map((r, i) => (
                <Animated.View key={r.room.id} {...MOTION}>
                  {i > 0 ? <Divider /> : null}
                  {roomRow(r, rooms, i)}
                </Animated.View>
              ))
            )}
          </View>
        </Animated.View>
      ))}
      {canEdit ? (
        <Animated.View layout={MOTION.layout} style={card}>
          <Row
            icon="plus"
            accent
            chevron={false}
            label={t("group.addRoom")}
            onPress={() => router.push(`/g/${groupId}/add-room`)}
          />
          <Divider />
          {newSection === null ? (
            <Row icon="plus" accent chevron={false} label={t("gs.addSection")} onPress={() => setNewSection("")} />
          ) : (
            <View style={s.sectionEdit}>
              <Input
                label={t("gs.sectionName")}
                autoFocus
                maxLength={40}
                value={newSection}
                onChangeText={setNewSection}
                style={s.flex}
              />
              <Tool label={t("common.cancel")} icon="close" onPress={() => setNewSection(null)} />
              <Tool
                label={t("gs.addSection")}
                icon="check"
                tone="accent"
                disabled={busy || newSection.trim() === ""}
                onPress={() =>
                  run(
                    () => session.call("groups.createSection", { groupId, name: newSection.trim() as never }),
                    () => setNewSection(null),
                  )
                }
              />
            </View>
          )}
        </Animated.View>
      ) : null}
    </>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  ltr: { writingDirection: "ltr" },
  card: { borderRadius: radius + 4, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", gap: 4, paddingStart: 16, paddingEnd: 4, minHeight: 34 },
  title: { flex: 1, fontSize: 13, fontWeight: "600" },
  room: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    minHeight: 50,
    paddingVertical: 8,
  },
  roomName: { fontSize: 16, fontWeight: "500" },
  topic: { fontSize: 13 },
  empty: { padding: 16 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 14, paddingBottom: 12, paddingTop: 2 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  actionText: { fontSize: 13, fontWeight: "500" },
  edit: { padding: 12, gap: 8 },
  sectionEdit: { flexDirection: "row", alignItems: "center", gap: 4, padding: 8 },
  tools: { flexDirection: "row", justifyContent: "flex-end", gap: 4 },
  tool: { width: 36, height: 36, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  input: { height: 40, borderWidth: 1, borderRadius: radius, paddingHorizontal: 10, fontSize: 15 },
})
