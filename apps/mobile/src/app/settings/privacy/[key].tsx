// One privacy rule (web PrivacyKeyPage): Everybody / My contacts / Nobody, then the exception lists that base shows.
import {
  exceptionLists,
  personById,
  PRIVACY_BASE_ORDER,
  PRIVACY_ORDER,
  privacyRule,
  shownName,
  withoutException,
} from "@nawah/client"
import type { PrivacyKey } from "@nawah/contracts"
import { router, Stack, useLocalSearchParams } from "expo-router"
import { Fragment } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import Animated, { FadeIn } from "react-native-reanimated"
import { useSession, useSessionState } from "../../../bridge/provider.tsx"
import { tick } from "../../../components/feel.ts"
import { toastError } from "../../../components/toast.tsx"
import { Icon } from "../../../components/ui.tsx"
import { updateRule } from "../../../features/privacy/actions.ts"
import { IconAction, PersonRow } from "../../../features/privacy/ui.tsx"
import { Divider, Group, Page, Row } from "../../../features/settings/ui.tsx"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"

export default function PrivacyRulePage() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const param = useLocalSearchParams<{ key: string }>().key
  const key = PRIVACY_ORDER.find((k) => k === param) as PrivacyKey | undefined
  if (!key) return null
  const rule = privacyRule(store, key)
  const shows = exceptionLists(rule.base)
  const list = (which: "allow" | "deny") => (
    <Group title={t(which === "allow" ? "privacy.alwaysAllow" : "privacy.neverAllow")}>
      {rule[which].map((id) => {
        const p = personById(store, id)
        const name = p ? shownName(p.person) : id
        const remove = (
          <IconAction
            icon="close"
            danger
            label={t("privacy.removeName", { name })}
            onPress={() => void updateRule(session, key, (r) => withoutException(r, which, id)).catch(toastError)}
          />
        )
        return (
          <Fragment key={id}>
            {p ? <PersonRow p={p} sub={`@${p.person.handle}`} trailing={remove} /> : null}
            <Divider />
          </Fragment>
        )
      })}
      <Row
        icon="userPlus"
        accent
        chevron={false}
        label={t("privacy.addPeople")}
        onPress={() => router.push({ pathname: "/pick-people", params: { target: which, key } })}
      />
    </Group>
  )
  return (
    <Page>
      <Stack.Screen options={{ title: t(`privacy.key.${key}`) }} />
      <Group title={t(`privacy.question.${key}`)} note={t(`privacy.hint.${key}`)}>
        <View accessibilityRole="radiogroup" accessibilityLabel={t(`privacy.question.${key}`)}>
          {PRIVACY_BASE_ORDER.map((base, i) => {
            const on = rule.base === base
            return (
              <Fragment key={base}>
                {i > 0 ? <Divider /> : null}
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={t(`privacy.base.${base}`)}
                  android_ripple={{ color: c.hover }}
                  onPress={() => {
                    tick()
                    void updateRule(session, key, (r) => ({ ...r, base })).catch(toastError)
                  }}
                  style={s.radioRow}
                >
                  <Text style={[s.label, { color: c.ink }]}>{t(`privacy.base.${base}`)}</Text>
                  <View
                    style={[
                      s.radio,
                      on ? { backgroundColor: c.accent } : { borderWidth: 1, borderColor: c.ruleStrong },
                    ]}
                  >
                    {on ? <Icon name="check" size={13} color={c.accentInk} /> : null}
                  </View>
                </Pressable>
              </Fragment>
            )
          })}
        </View>
      </Group>
      <Animated.View key={rule.base} entering={FadeIn.duration(150)} style={s.lists}>
        {shows.deny ? list("deny") : null}
        {shows.allow ? list("allow") : null}
        <Text style={[s.hint, { color: c.muted }]}>{t("privacy.exceptionsHint")}</Text>
      </Animated.View>
    </Page>
  )
}

const s = StyleSheet.create({
  radioRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 14 },
  label: { flex: 1, fontSize: 14, fontWeight: "500" },
  radio: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  lists: { gap: 24 },
  hint: { fontSize: 12, lineHeight: 20, paddingHorizontal: 4, marginTop: -16 },
})
