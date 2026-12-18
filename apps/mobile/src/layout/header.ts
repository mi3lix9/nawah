import { font } from "../font.ts"
import { useLook } from "../theme.ts"

/** Native Stack header colors from the theme and scheme: every stack's `screenOptions` starts from these. */
export const useHeaderLook = () => {
  const c = useLook().colors
  return {
    headerStyle: { backgroundColor: c.bg },
    headerLargeStyle: { backgroundColor: c.bg },
    headerTintColor: c.ink,
    headerTitleStyle: { color: c.ink, fontFamily: font("600").fontFamily },
    headerLargeTitleStyle: { color: c.ink, fontFamily: font("700").fontFamily },
    headerShadowVisible: false,
    contentStyle: { backgroundColor: c.bg },
  } as const
}
