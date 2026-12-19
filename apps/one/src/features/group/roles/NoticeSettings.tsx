// Group settings › General › System messages: the room join notices go to (or Off), and who sees who removed someone.
import type { GroupView } from "@nawah/client"
import type { RemoverShown, SystemMessageSettings } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { Select, useToast } from "../../../ui/index.ts"
import { Segmented } from "../../bot/access.tsx"
import { SettingsGroup } from "../../settings/parts.tsx"

const OFF = "off"

export const NoticeSettings = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const toast = useToast()
  const groupId = view.group.id
  const [settings, setSettings] = useState<SystemMessageSettings | null>(null)
  useEffect(() => {
    let live = true
    session.call("groups.systemMessages", { groupId }).then(
      (s) => live && setSettings(s),
      (e: Error) => toast(e.message),
    )
    return () => {
      live = false
    }
  }, [session, groupId, toast])

  const rooms = view.rooms.map((r) => r.room)
  // Ids are time-ordered, so the smallest is the Group's first room: the default, and where other notices go.
  const first = rooms.reduce<(typeof rooms)[number] | null>((a, r) => (a === null || r.id < a.id ? r : a), null)
  const save = (next: SystemMessageSettings) => {
    const was = settings
    setSettings(next)
    session.call("groups.setSystemMessages", { groupId, ...next }).then(setSettings, (e: Error) => {
      setSettings(was)
      toast(e.message)
    })
  }
  if (settings === null)
    return (
      <SettingsGroup title={t("notices.title")}>
        <li className="px-3.5 py-3 text-sm text-[var(--muted)]">{t("common.loading")}</li>
      </SettingsGroup>
    )
  return (
    <SettingsGroup title={t("notices.title")} hint={first ? t("notices.others", { room: first.name }) : undefined}>
      <li className="flex flex-col gap-1 px-3.5 py-3">
        <Select
          label={t("notices.joinRoom")}
          value={settings.joinRoomId ?? OFF}
          options={[
            ...rooms.map((r) => ({
              value: r.id as string,
              label: r.id === first?.id ? t("notices.default", { room: `#${r.name}` }) : `#${r.name}`,
            })),
            { value: OFF, label: t("notices.off") },
          ]}
          onPick={(v) => save({ ...settings, joinRoomId: v === OFF ? null : (v as never) })}
        />
        <p className="text-xs text-[var(--muted)]">{t("notices.joinHint")}</p>
      </li>
      <li className="flex flex-col gap-1 px-3.5 py-3">
        <Segmented
          label={t("notices.remover")}
          value={settings.showRemover}
          options={[
            { value: "everyone", label: t("notices.everyone") },
            { value: "admins", label: t("notices.admins") },
            { value: "none", label: t("notices.none") },
          ]}
          pick={(v) => save({ ...settings, showRemover: v as RemoverShown })}
        />
        <p className="text-xs text-[var(--muted)]">{t("notices.removerHint")}</p>
      </li>
    </SettingsGroup>
  )
}
