// A file row, a location card with a map drawn here (no tile server), and a contact card.
import { directory, formatBytes, locationUrl, sameId, type Store, whoOf } from "@nawah/client"
import type { Contact, Location, Media } from "@nawah/contracts"
import { router } from "expo-router"
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native"
import Svg, { Circle, Path } from "react-native-svg"
import { useSession } from "../../../bridge/provider.tsx"
import { toast, toastError } from "../../../components/toast.tsx"
import { Avatar, Icon } from "../../../components/ui.tsx"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"
import { fillOn, isDark, tint } from "./tint.ts"
import { resolveMediaUrl } from "./url.ts"

const open = (url: string) => Linking.openURL(url).catch(() => toast(t("content.cantOpen")))

/** The extension as the icon's label: "PDF", "ZIP"; none for a name without one. */
const extOf = (name: string) => /\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1]?.toUpperCase() ?? ""

export const FileRow = ({ m, ink, mine }: { m: Media; ink: string; mine: boolean }) => {
  const { fill, on } = fillOn(useColors(), mine)
  const session = useSession()
  const ext = extOf(m.name)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("content.download", { name: m.name, size: formatBytes(m.size) })}
      onPress={() => resolveMediaUrl(session, m.id).then(open, toastError)}
      style={({ pressed }) => [s.file, pressed && { opacity: 0.7 }]}
    >
      <View style={[s.fileIcon, { backgroundColor: fill }]}>
        {ext ? <Text style={[s.ext, { color: on }]}>{ext}</Text> : <Icon name="file" size={20} color={on} />}
      </View>
      <View style={s.words}>
        <Text numberOfLines={1} ellipsizeMode="middle" style={[s.name, { color: ink }]}>
          {m.name}
        </Text>
        <View style={s.sizeRow}>
          <Icon name="download" size={12} color={ink} />
          <Text style={[s.small, { color: ink }]}>{formatBytes(m.size)}</Text>
        </View>
      </View>
    </Pressable>
  )
}

/** A street-map look drawn with the theme's colors: blocks, two roads and a river, the pin at the middle. */
const MapArt = ({ width, height, dark }: { width: number; height: number; dark: boolean }) => {
  const c = useColors()
  // Roads light on any background: white on a pale card, a soft white on a dark one.
  const road = dark ? "rgba(255,255,255,0.32)" : "#ffffff"
  return (
    <View style={{ width, height, backgroundColor: tint(c.accent, 0.12) }}>
      <Svg width={width} height={height}>
        <Path
          d={`M0 ${height * 0.7} C ${width * 0.3} ${height * 0.55}, ${width * 0.6} ${height}, ${width} ${height * 0.8}`}
          stroke={tint(c.accent, 0.35)}
          strokeWidth={14}
          fill="none"
        />
        <Path d={`M0 ${height * 0.35} L ${width} ${height * 0.25}`} stroke={road} strokeWidth={8} />
        <Path d={`M${width * 0.62} 0 L ${width * 0.48} ${height}`} stroke={road} strokeWidth={8} />
        <Path d={`M${width * 0.15} 0 L ${width * 0.25} ${height}`} stroke={road} strokeWidth={4} />
        <Path d={`M0 ${height * 0.9} L ${width} ${height * 0.6}`} stroke={road} strokeWidth={4} />
        <Circle cx={width / 2} cy={height / 2 + 6} r={10} fill={tint(c.accent, 0.25)} />
      </Svg>
      <View style={[s.pin, { left: width / 2 - 14, top: height / 2 - 30 }]}>
        <Icon name="location" size={28} color={c.danger} />
      </View>
    </View>
  )
}

/** Left-to-right inside any paragraph (U+2066…U+2069): numbers and phones keep their order in Arabic. */
const ltr = (text: string) => `\u2066${text}\u2069`

const fixed = (n: number) => n.toFixed(5).replace(/0+$/, "").replace(/\.$/, "")

export const LocationCard = ({ l, ink, mine }: { l: Location; ink: string; mine: boolean }) => {
  const c = useColors()
  const os = Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web"
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={t("content.location", { place: l.title ?? `${fixed(l.latitude)}, ${fixed(l.longitude)}` })}
      onPress={() => void open(locationUrl(l, os))}
      style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}
    >
      <View style={s.map}>
        <MapArt width={264} height={132} dark={isDark(mine ? c.bubbleMe : c.surface2)} />
      </View>
      <View style={s.place}>
        {l.title ? (
          <Text numberOfLines={1} style={[s.name, { color: ink }]}>
            {l.title}
          </Text>
        ) : null}
        <Text numberOfLines={2} style={[s.small, { color: ink }]}>
          {l.address ?? ltr(`${fixed(l.latitude)}, ${fixed(l.longitude)}`)}
        </Text>
      </View>
    </Pressable>
  )
}

export const ContactCard = ({
  store,
  contact,
  ink,
  mine,
}: {
  store: Store
  contact: Contact
  ink: string
  mine: boolean
}) => {
  const c = useColors()
  const session = useSession()
  const who = contact.memberId ? whoOf(directory(store), contact.memberId) : null
  const me = sameId(contact.memberId, store.me?.person.id ?? null)
  const reach = contact.phone ?? contact.email
  const message = () =>
    session
      .call("chats.open", { personId: contact.memberId as never })
      .then((x) => router.push(`/c/${x.id}`), toastError)
  return (
    <View accessibilityLabel={t("content.contact", { name: contact.name })} style={s.contact}>
      <View style={s.contactRow}>
        <Avatar name={contact.name} color={who?.color ?? c.accent} size={44} />
        <View style={s.words}>
          <Text numberOfLines={1} style={[s.name, { color: ink }]}>
            {contact.name}
          </Text>
          {reach ? (
            <Text
              accessibilityRole="link"
              onPress={() => void open(contact.phone ? `tel:${contact.phone}` : `mailto:${contact.email}`)}
              numberOfLines={1}
              style={[s.small, { color: mine ? ink : c.accent }]}
            >
              {ltr(reach)}
            </Text>
          ) : who ? (
            <Text numberOfLines={1} style={[s.small, { color: ink }]}>{`@${who.handle}`}</Text>
          ) : null}
        </View>
      </View>
      {contact.memberId && !me && !who?.bot ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => void message()}
          style={({ pressed }) => [
            s.action,
            { borderTopColor: tint(ink, 0.15) },
            pressed && { backgroundColor: tint(ink, 0.08) },
          ]}
        >
          <Text style={[s.actionText, { color: mine ? ink : c.accent }]}>{t("content.message")}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const s = StyleSheet.create({
  file: { flexDirection: "row", alignItems: "center", gap: 10, width: 240, paddingVertical: 2 },
  fileIcon: { width: 44, height: 44, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  ext: { fontSize: 11, fontWeight: "700", letterSpacing: 0.3 },
  words: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: "500" },
  sizeRow: { flexDirection: "row", alignItems: "center", gap: 4, opacity: 0.75 },
  small: { fontSize: 13, lineHeight: 18, opacity: 0.8 },
  card: { width: 264, gap: 6 },
  map: { borderRadius: 8, overflow: "hidden" },
  pin: { position: "absolute" },
  place: { gap: 1 },
  contact: { width: 240 },
  contactRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 2 },
  action: { marginTop: 8, marginHorizontal: -12, paddingVertical: 8, borderTopWidth: 1, alignItems: "center" },
  actionText: { fontSize: 14, fontWeight: "600" },
})
