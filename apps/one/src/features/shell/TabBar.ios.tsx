// The system's own tab bar on an iPhone (Liquid Glass from iOS 26). Beside the list, and in the strip, it is ours.
import { iOS } from "one/ios"
import { useSafeAreaInsets } from "one"
import { useRef } from "react"
import { dir } from "../../app/appearance.ts"
import { useMobile } from "../../app/layout.ts"
import { navigate } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { haptic } from "../../motion/index.ts"
import { useThemeScope } from "../../ui/theme.ts"
import { ROOTS, TabBar as Drawn, useTabs } from "./TabBar.tsx"
import type { Tab } from "./tabs.ts"

/** The bar over the space for the home indicator. */
const BAR = 49

export const TabBar = (p: { tab: Tab; stacked?: boolean }) =>
  useMobile() && !p.stacked ? <System {...p} /> : <Drawn {...p} />

const System = ({ tab }: { tab: Tab }) => {
  const { tabs, again } = useTabs(tab)
  const { bottom } = useSafeAreaInsets()
  const tint = (useThemeScope().style as Record<string, string | undefined>)["--accent"]
  /** Goes up with every change that didn't begin in the bar. */
  const at = useRef({ tab, revision: 0 })
  if (at.current.tab !== tab) at.current = { tab, revision: at.current.revision + 1 }
  return (
    // Its pages are empty: the lists stay where they are and run under it, with their places.
    <div className="absolute inset-x-0 bottom-0" style={{ height: BAR + bottom }}>
      <iOS.TabView
        style={{ height: BAR + bottom }}
        swiftStyle={{
          environmentLayoutDirection: dir === "rtl" ? "rightToLeft" : "leftToRight",
          ...(tint ? { tint } : {}),
        }}
        selection={tab}
        revision={at.current.revision}
        onSelectionChange={(id) => {
          haptic("select")
          void navigate(ROOTS[id as Tab])
        }}
        onReselect={() => void (again() || navigate(ROOTS[tab]))}
      >
        {tabs.map(({ id, label, icon, badge, dot }) => (
          <iOS.Tab
            key={id}
            value={id}
            titleKey={label}
            image={`tab-${icon}`}
            navigationStack={false}
            {...(badge
              ? {
                  badge: badge > 99 ? "99+" : badge,
                  accessibilityLabel: `${label}, ${t("list.unreadCount", { count: badge })}`,
                }
              : {})}
            {...(dot && !badge ? { badge: " " } : {})}
          >
            <span />
          </iOS.Tab>
        ))}
      </iOS.TabView>
    </div>
  )
}
