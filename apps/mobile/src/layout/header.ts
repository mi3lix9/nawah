import { useLook } from "../theme.ts"

/** Native Stack header colors from the theme and scheme: every stack's `screenOptions` starts from these. */
export const useHeaderLook = () => {
  const c = useLook().colors
  return {
    headerStyle: { backgroundColor: c.bg },
    headerLargeStyle: { backgroundColor: c.bg },
    headerTintColor: c.ink,
    headerTitleStyle: { color: c.ink },
    headerLargeTitleStyle: { color: c.ink },
    headerShadowVisible: false,
    contentStyle: { backgroundColor: c.bg },
  } as const
}
