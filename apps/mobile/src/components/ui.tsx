import { type Dot, initials } from "@nawah/ui/names"
import { SymbolView, type SymbolViewProps } from "expo-symbols"
import type { ReactNode, Ref } from "react"
import {
  I18nManager,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
} from "react-native"
import { t } from "../i18n/index.ts"
import { type Colors, radius, useColors } from "../theme.ts"

/** The web's `Icon` names, as SF Symbols and Material Symbols. */
const icons = {
  bot: { ios: "cpu", android: "smart_toy" },
  grip: { ios: "line.3.horizontal", android: "drag_indicator" },
  minus: { ios: "minus", android: "remove" },
  ban: { ios: "nosign", android: "block" },
  plus: { ios: "plus", android: "add" },
  compose: { ios: "square.and.pencil", android: "edit_square" },
  more: { ios: "ellipsis", android: "more_horiz" },
  sidebar: { ios: "sidebar.left", android: "side_navigation" },
  search: { ios: "magnifyingglass", android: "search" },
  laptop: { ios: "laptopcomputer", android: "laptop" },
  logout: { ios: "rectangle.portrait.and.arrow.right", android: "logout" },
  copy: { ios: "doc.on.doc", android: "content_copy" },
  check: { ios: "checkmark", android: "check" },
  reply: { ios: "arrowshape.turn.up.left", android: "reply" },
  forward: { ios: "arrowshape.turn.up.right", android: "forward" },
  select: { ios: "checkmark.circle", android: "check_circle" },
  thread: { ios: "bubble.left.and.text.bubble.right", android: "forum" },
  send: { ios: "arrow.up", android: "send" },
  wrench: { ios: "wrench.and.screwdriver", android: "build" },
  shield: { ios: "checkmark.shield", android: "shield" },
  close: { ios: "xmark", android: "close" },
  edit: { ios: "pencil", android: "edit" },
  trash: { ios: "trash", android: "delete" },
  hand: { ios: "hand.raised", android: "back_hand" },
  terminal: { ios: "terminal", android: "terminal" },
  file: { ios: "doc", android: "description" },
  hash: { ios: "number", android: "tag" },
  back: { ios: "chevron.left", android: "arrow_back" },
  chevronDown: { ios: "chevron.down", android: "expand_more" },
  chevronUp: { ios: "chevron.up", android: "expand_less" },
  link: { ios: "link", android: "link" },
  users: { ios: "person.2", android: "group" },
  chat: { ios: "bubble.left", android: "chat_bubble" },
  settings: { ios: "gearshape", android: "settings" },
  expand: { ios: "arrow.up.left.and.arrow.down.right", android: "open_in_full" },
  chevronRight: { ios: "chevron.right", android: "chevron_right" },
  person: { ios: "person.crop.circle", android: "account_circle" },
  smile: { ios: "face.smiling", android: "mood" },
  palette: { ios: "paintpalette", android: "palette" },
  globe: { ios: "globe", android: "language" },
  lock: { ios: "lock", android: "lock" },
  emoji: { ios: "face.smiling", android: "mood" },
  keyboard: { ios: "keyboard", android: "keyboard" },
  backspace: { ios: "delete.left", android: "backspace" },
  clock: { ios: "clock", android: "schedule" },
  eye: { ios: "eye", android: "visibility" },
  eyeOff: { ios: "eye.slash", android: "visibility_off" },
  attach: { ios: "paperclip", android: "attach_file" },
  camera: { ios: "camera", android: "photo_camera" },
  gallery: { ios: "photo.on.rectangle", android: "photo_library" },
  location: { ios: "mappin.and.ellipse", android: "location_on" },
  poll: { ios: "chart.bar", android: "bar_chart" },
  todo: { ios: "checklist", android: "checklist" },
  contact: { ios: "person.crop.circle", android: "contact_page" },
  music: { ios: "music.note", android: "music_note" },
  mic: { ios: "mic", android: "mic" },
  play: { ios: "play.fill", android: "play_arrow" },
  pause: { ios: "pause.fill", android: "pause" },
  download: { ios: "arrow.down", android: "download" },
  myLocation: { ios: "location.fill", android: "my_location" },
  phone: { ios: "phone", android: "call" },
  mail: { ios: "envelope", android: "mail" },
  userPlus: { ios: "person.badge.plus", android: "person_add" },
  userCheck: { ios: "person.crop.circle.badge.checkmark", android: "how_to_reg" },
  contacts: { ios: "person.crop.rectangle.stack", android: "contacts" },
  image: { ios: "photo", android: "image" },
  checkCheck: { ios: "checkmark.message", android: "done_all" },
} satisfies Record<string, Extract<SymbolViewProps["name"], object>>
const MIRRORED = new Set<keyof typeof icons>([
  "back",
  "send",
  "logout",
  "reply",
  "forward",
  "backspace",
  "chevronRight",
])

export const Icon = ({ name, size = 18, color }: { name: keyof typeof icons; size?: number; color?: string }) => {
  const c = useColors()
  return (
    <SymbolView
      name={icons[name]}
      size={size}
      tintColor={color ?? c.ink2}
      // Arrows that point along the reading direction turn around right-to-left.
      style={I18nManager.isRTL && MIRRORED.has(name) ? s.mirror : undefined}
    />
  )
}

/** `packages/ui` StatusDot colors. */
const dotColor = (c: Colors, dot: Dot) =>
  ({
    online: c.ok,
    away: c.away,
    dnd: c.dnd,
    offline: c.offline,
    idle: c.ok,
    working: c.accent,
    "needs-you": c.warn,
    off: c.offline,
  })[dot]

export const StatusDot = ({ dot, size = 10 }: { dot: Dot; size?: number }) => {
  const c = useColors()
  return (
    <View
      style={{
        width: size + 4,
        height: size + 4,
        borderRadius: 999,
        borderWidth: 2,
        borderColor: c.bg,
        backgroundColor: dotColor(c, dot),
      }}
    />
  )
}

/** The web's Avatar: a photo, or initials on a color; round for people and Bots, a rounded square for Groups. */
export const Avatar = (o: {
  name: string
  color: string
  shape?: "round" | "square"
  size?: number
  dot?: Dot | null
  bot?: boolean
  /** A photo (data URI) in place of the initials tile. */
  uri?: string | null
}) => {
  const size = o.size ?? 40
  const borderRadius = o.shape === "square" ? Math.round(size * 0.28) : 999
  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no-hide-descendants">
      {o.uri ? (
        <Image
          source={{ uri: o.uri }}
          accessibilityIgnoresInvertColors
          style={{ width: size, height: size, borderRadius }}
        />
      ) : (
        <View style={[s.avatar, { borderRadius, backgroundColor: o.color }]}>
          {o.bot ? (
            <Icon name="bot" size={Math.round(size * 0.5)} color="#ffffff" />
          ) : (
            <Text style={[s.initials, { fontSize: Math.round(size * 0.38) }]}>{initials(o.name)}</Text>
          )}
        </View>
      )}
      {o.dot ? (
        <View style={s.dot}>
          <StatusDot dot={o.dot} size={Math.max(9, Math.round(size * 0.27))} />
        </View>
      ) : null}
    </View>
  )
}

export const BotBadge = () => {
  const c = useColors()
  return (
    <View style={[s.botBadge, { backgroundColor: c.botSoft }]}>
      <Icon name="bot" size={11} color={c.bot} />
      <Text style={[s.botBadgeText, { color: c.bot }]}>{t("badge.bot")}</Text>
    </View>
  )
}

/** A count pill; `mention` is the @ marker. */
export const Badge = ({ count, mention, label }: { count?: number; mention?: boolean; label: string }) => {
  const c = useColors()
  return (
    <Text accessibilityLabel={label} style={[s.badge, { backgroundColor: c.accent, color: c.accentInk }]}>
      {mention ? "@" : String(count ?? "")}
    </Text>
  )
}

export const Button = (p: {
  label: string
  onPress: () => void
  kind?: "primary" | "plain" | "danger"
  disabled?: boolean
}) => {
  const c = useColors()
  const kind = p.kind ?? "primary"
  return (
    <Pressable
      accessibilityRole="button"
      disabled={p.disabled}
      onPress={p.onPress}
      hitSlop={6}
      style={({ pressed }) => [
        s.button,
        kind === "primary" && { backgroundColor: c.accent },
        pressed && { opacity: 0.9, transform: [{ scale: 0.98 }] },
        p.disabled && { opacity: 0.5 },
      ]}
    >
      <Text
        style={[s.buttonText, { color: kind === "primary" ? c.accentInk : kind === "danger" ? c.danger : c.accent }]}
      >
        {p.label}
      </Text>
    </Pressable>
  )
}

/** A labelled input; `error` shows under it in red, `end` sits inside its end edge (a show-password toggle). */
export const Field = ({
  label,
  error,
  end,
  ...input
}: TextInputProps & { label: string; error?: string | undefined; end?: ReactNode; ref?: Ref<TextInputInstance> }) => {
  const c = useColors()
  return (
    <View style={s.field}>
      <Text style={[s.label, { color: c.ink }]}>{label}</Text>
      <View>
        <TextInput
          placeholderTextColor={c.muted}
          accessibilityLabel={label}
          accessibilityHint={error}
          {...input}
          style={[
            s.input,
            { borderColor: error ? c.danger : c.ruleStrong, backgroundColor: c.bg, color: c.ink },
            end ? s.inputWithEnd : null,
          ]}
        />
        {end ? <View style={s.end}>{end}</View> : null}
      </View>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={[s.fieldError, { color: c.danger }]}>
          {error}
        </Text>
      ) : null}
    </View>
  )
}

export const ErrorText = ({ children }: { children: ReactNode }) => {
  const c = useColors()
  return (
    <Text accessibilityRole="alert" style={[s.error, { backgroundColor: c.dangerSoft, color: c.danger }]}>
      {children}
    </Text>
  )
}

const s = StyleSheet.create({
  mirror: { transform: [{ scaleX: -1 }] },
  avatar: { flex: 1, alignItems: "center", justifyContent: "center" },
  initials: { color: "#ffffff", fontWeight: "600" },
  dot: { position: "absolute", end: -3, bottom: -3 },
  botBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  botBadgeText: { fontSize: 10, fontWeight: "600", letterSpacing: 0.4 },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    textAlign: "center",
    lineHeight: 20,
    fontSize: 11,
    fontWeight: "600",
    overflow: "hidden",
  },
  // Web Button: h-9 rounded-md px-4 text-sm font-medium.
  button: {
    height: 36,
    borderRadius: radius - 2,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  buttonText: { fontSize: 14, fontWeight: "500" },
  field: { gap: 4 },
  label: { fontSize: 14, fontWeight: "500" },
  input: { height: 40, borderWidth: 1, borderRadius: radius - 2, paddingHorizontal: 12, fontSize: 15 },
  inputWithEnd: { paddingEnd: 44 },
  end: { position: "absolute", end: 0, top: 0, bottom: 0, width: 44, alignItems: "center", justifyContent: "center" },
  fieldError: { fontSize: 13 },
  error: { borderRadius: radius, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, overflow: "hidden" },
})
