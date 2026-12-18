import { SettingsNav } from "../../src/features/settings/SettingsNav.tsx"
import { SettingsView } from "../../src/features/settings/SettingsView.tsx"

// "/settings": the web shows the Settings list in the shell's column; native's Settings tab is the list.
export default function Settings() {
  return process.env.ONE_PLATFORM === "web" ? <SettingsView page={null} /> : <SettingsNav />
}
