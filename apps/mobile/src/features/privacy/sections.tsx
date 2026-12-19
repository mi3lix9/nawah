// The top of Privacy and Security (web PrivacySections): the six rules, Read receipts, Blocked people.
import { PRIVACY_ORDER, privacySummary } from "@nawah/client"
import type { PrivacyKey } from "@nawah/contracts"
import { router } from "expo-router"
import { Fragment, useEffect } from "react"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { toastError } from "../../components/toast.tsx"
import type { Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { Divider, Group, Row, Toggle } from "../settings/ui.tsx"
import { loadPrivacy, setReadReceipts } from "./actions.ts"

/** Each key's tile (web PRIVACY_TILES). */
export const TILES: Record<PrivacyKey, readonly [Parameters<typeof Icon>[0]["name"], string]> = {
  lastSeen: ["clock", "#22c55e"],
  photo: ["image", "#3b82f6"],
  messages: ["chat", "#8b5cf6"],
  groupAdds: ["users", "#f97316"],
  search: ["search", "#14b8a6"],
  forwards: ["forward", "#0ea5e9"],
}

export const PrivacySections = () => {
  const session = useSession()
  const { store } = useSessionState()
  useEffect(() => void loadPrivacy(session).catch(() => {}), [session])
  const privacy = store.privacy
  return (
    <>
      <Group title={t("privacy.section")}>
        {PRIVACY_ORDER.map((key, i) => (
          <Fragment key={key}>
            {i > 0 ? <Divider /> : null}
            <Row
              icon={TILES[key][0]}
              tile={TILES[key][1]}
              label={t(`privacy.key.${key}`)}
              value={privacySummary(privacy[key])}
              onPress={() => router.push(`/settings/privacy/${key}`)}
            />
          </Fragment>
        ))}
      </Group>
      <Group note={t("privacy.readReceiptsHint")}>
        <Toggle
          icon="checkCheck"
          tile="#16a34a"
          label={t("privacy.readReceipts")}
          value={privacy.readReceipts}
          onChange={(on) => void setReadReceipts(session, on).catch(toastError)}
        />
      </Group>
      <Group>
        <Row
          icon="ban"
          tile="#ef4444"
          label={t("blocked.title")}
          {...(store.blocked.length > 0 ? { value: store.blocked.length.toLocaleString() } : {})}
          onPress={() => router.push("/settings/blocked")}
        />
      </Group>
    </>
  )
}
