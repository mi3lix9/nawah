import { useSystemScheme } from "one"
import { useUi } from "../../../app/ui.ts"

/** The light/dark scheme on screen (web `schemeOf`). */
export const useScheme = (): "light" | "dark" => {
  const theme = useUi((u) => u.theme)
  const system = useSystemScheme()
  return theme === "system" ? system : theme
}
