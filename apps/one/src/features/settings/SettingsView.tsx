// Port of apps/web/src/features/settings/view.ts (SettingsView); page null is the bare /settings. Placeholder until the feature agent fills it.
import { Placeholder } from "../../app/Placeholder.tsx"
import type { SettingsPage } from "../../app/nav.ts"

export const SettingsView = ({ page }: { page: SettingsPage | null }) => <Placeholder name="SettingsView" props={{ page }} />
