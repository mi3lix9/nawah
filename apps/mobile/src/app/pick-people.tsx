// The person picker (web PeoplePicker): for a rule's Always / Never allow, Blocked people, or a new Contact. Search,
// my Contacts then other people, ticks, and one button that adds them all.
import { isContact, pickerPeople, privacyRule, PRIVACY_ORDER, shownName, withExceptions } from "@nawah/client"
import type { PersonWithStatus, PrivacyKey } from "@nawah/contracts"
import { router, useLocalSearchParams } from "expo-router"
import { useEffect, useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../bridge/provider.tsx"
import { tick } from "../components/feel.ts"
import { toast, toastError } from "../components/toast.tsx"
import { Button, Icon } from "../components/ui.tsx"
import { MemberAvatar } from "../features/photo/photo.tsx"
import { Sheet } from "../features/group/sheet.tsx"
import { addContacts, block, saveRule } from "../features/privacy/actions.ts"
import { SearchPill } from "../features/privacy/ui.tsx"
import { t } from "../i18n/index.ts"
import { useColors } from "../theme.ts"

type Target = "allow" | "deny" | "block" | "contact"

export default function PickPeople() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const params = useLocalSearchParams<{ target: string; key?: string }>()
  const target: Target = (["allow", "deny", "block", "contact"] as const).find((x) => x === params.target) ?? "contact"
  const key = PRIVACY_ORDER.find((k) => k === params.key) as PrivacyKey | undefined
  const [query, setQuery] = useState("")
  const [found, setFound] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [picked, setPicked] = useState<ReadonlyArray<string>>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) return setFound([])
    let live = true
    const id = setTimeout(
      () =>
        void session
          .call("people.search", { query: q, limit: 20 })
          .then((people) => live && setFound(people))
          .catch(() => {}),
      250,
    )
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [query, session])
  const skip = new Set<string>(
    target === "block"
      ? store.blocked.map((p) => p.person.id)
      : target === "contact"
        ? store.contacts.map((p) => p.person.id)
        : key
          ? privacyRule(store, key)[target]
          : [],
  )
  const people = pickerPeople(store, query, found).filter(
    (p) => !skip.has(p.person.id) && !(target === "contact" && p.person.contact),
  )
  const contacts = people.filter((p) => isContact(store, p.person.id))
  const others = people.filter((p) => !isContact(store, p.person.id))
  const toggle = (id: string) => (tick(), setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id])))
  const submit = () => {
    if (busy || picked.length === 0) return
    setBusy(true)
    const one = picked.length === 1 ? people.find((p) => p.person.id === picked[0]) : undefined
    const work =
      target === "contact"
        ? addContacts(session, picked)
        : target === "block"
          ? block(session, picked).then(() => one && toast(t("blocked.blocked", { name: shownName(one.person) })))
          : key
            ? saveRule(session, key, withExceptions(privacyRule(store, key), target, picked))
            : Promise.resolve()
    void work.then(() => router.back(), toastError).finally(() => setBusy(false))
  }
  const title =
    target === "allow"
      ? t("privacy.alwaysAllow")
      : target === "deny"
        ? t("privacy.neverAllow")
        : target === "block"
          ? t("blocked.add")
          : t("contacts.addPerson")
  const group = (heading: string, list: ReadonlyArray<PersonWithStatus>) =>
    list.length === 0 ? null : (
      <View key={heading}>
        <Text style={[s.heading, { color: c.muted }]}>{heading}</Text>
        {list.map((p) => {
          const on = picked.includes(p.person.id)
          return (
            <Pressable
              key={p.person.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${shownName(p.person)} @${p.person.handle}`}
              onPress={() => toggle(p.person.id)}
              style={({ pressed }) => [s.row, pressed && { backgroundColor: c.hover }]}
            >
              <MemberAvatar member={p.person} name={p.person.displayName} color={p.person.avatarColor} size={36} />
              <View style={s.flex}>
                <Text numberOfLines={1} style={[s.name, { color: c.ink }]}>
                  {shownName(p.person)}
                </Text>
                <Text numberOfLines={1} style={[s.handle, { color: c.muted }]}>{`@${p.person.handle}`}</Text>
              </View>
              <View
                style={[
                  s.tick,
                  on
                    ? { backgroundColor: target === "block" ? c.danger : c.accent }
                    : { borderWidth: 1, borderColor: c.ruleStrong },
                ]}
              >
                {on ? <Icon name="check" size={13} color={target === "block" ? "#ffffff" : c.accentInk} /> : null}
              </View>
            </Pressable>
          )
        })}
      </View>
    )
  const count = picked.length
  return (
    <Sheet title={title}>
      <SearchPill label={t("picker.search")} value={query} onChange={setQuery} />
      {people.length === 0 ? (
        <Text accessibilityRole="text" style={[s.none, { color: c.muted }]}>
          {t("picker.none")}
        </Text>
      ) : (
        <View>
          {group(t("picker.contacts"), contacts)}
          {group(t("picker.others"), others)}
        </View>
      )}
      {query.trim().length < 2 ? <Text style={[s.more, { color: c.muted }]}>{t("picker.typeMore")}</Text> : null}
      <Button
        label={
          count === 0
            ? t(target === "block" ? "blocked.block" : "privacy.addPeople")
            : t(target === "block" ? "picker.block" : "picker.add", { count })
        }
        disabled={count === 0 || busy}
        onPress={submit}
      />
    </Sheet>
  )
}

const s = StyleSheet.create({
  heading: { fontSize: 12, fontWeight: "500", paddingHorizontal: 8, paddingTop: 8, paddingBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 8, height: 56 },
  flex: { flex: 1, minWidth: 0 },
  name: { fontSize: 15 },
  handle: { fontSize: 12, writingDirection: "ltr", textAlign: "left" },
  tick: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  none: { paddingVertical: 24, textAlign: "center", fontSize: 14 },
  more: { textAlign: "center", fontSize: 12 },
})
