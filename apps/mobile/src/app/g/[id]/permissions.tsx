import { useLocalSearchParams } from "expo-router"
import { useSessionState } from "../../../bridge/provider.tsx"
import { PermissionsPanel } from "../../../features/group/permissions.tsx"
import { Sheet } from "../../../features/group/sheet.tsx"
import { t } from "../../../i18n/index.ts"

/** A room's or Section's Permissions, opened from Group settings › Rooms (`kind` room or section, `scope` its id). */
export default function Permissions() {
  const { id, kind, scope } = useLocalSearchParams<{ id: string; kind: string; scope: string }>()
  const view = useSessionState().store.groups[id]
  const name =
    kind === "section"
      ? view?.sections.find((x) => x.id === scope)?.name
      : view?.rooms.find((r) => r.room.id === scope)?.room.name
  // The name is isolated left-to-right, so "#general" stays whole in an Arabic title.
  return (
    <Sheet
      title={
        name
          ? `${t("perm.tab.permissions")} · \u2066${kind === "section" ? name : `#${name}`}\u2069`
          : t("perm.tab.permissions")
      }
    >
      {view ? (
        <PermissionsPanel view={view} scope={{ kind: kind === "section" ? "section" : "room", id: scope }} />
      ) : null}
    </Sheet>
  )
}
