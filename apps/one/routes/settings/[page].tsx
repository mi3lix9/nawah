import { useParams } from "one"
import { SETTINGS_PAGES, type SettingsPage } from "../../src/app/nav.ts"
import { NotFoundPane } from "../../src/app/NotFoundPane.tsx"
import { SettingsView } from "../../src/features/settings/SettingsView.tsx"

export default function SettingsPageRoute() {
  const page = useParams<{ page: string }>().page ?? ""
  return SETTINGS_PAGES.includes(page as SettingsPage) ? <SettingsView page={page as SettingsPage} /> : <NotFoundPane />
}
