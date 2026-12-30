// The system's own tab bar on an iPhone (Liquid Glass from iOS 26). Beside the list, and in the strip, it is ours.
// Its pages are empty: the lists stay where they are and run under the glass, so they keep their places. That is also why
// the bar doesn't get smaller while a list scrolls: it follows only a list in one of its own pages.
import { useSafeAreaInsets } from "one"
import { iOS } from "one/ios"
import { useRef } from "react"
import { dir } from "../../app/appearance.ts"
import { useMobile } from "../../app/layout.ts"
import { navigate } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { haptic } from "../../motion/index.ts"
import { useThemeScope } from "../../ui/theme.ts"
import { ROOTS, TabBar as Drawn, useTabs } from "./TabBar.tsx"
import type { Tab } from "./tabs.ts"

/** The bar's height over the space for the home indicator. */
const BAR = 49

const useHeight = () => BAR + useSafeAreaInsets().bottom

export const useTabsOver = (shown: boolean): number => {
  const height = useHeight()
  return useMobile() && shown ? height : 0
}

export const TabBar = (p: { tab: Tab; stacked?: boolean }) =>
  useMobile() && !p.stacked ? <System tab={p.tab} /> : <Drawn {...p} />

const System = ({ tab }: { tab: Tab }) => {
  const { tabs, again } = useTabs(tab)
  const height = useHeight()
  const tint = (useThemeScope().style as Record<string, string | undefined>)["--accent"]
  /** Goes up with every change that didn't begin in the bar. */
  const at = useRef({ tab, revision: 0 })
  if (at.current.tab !== tab) at.current = { tab, revision: at.current.revision + 1 }
  return (
    <div className="absolute inset-x-0 bottom-0" style={{ height }}>
      <iOS.TabView
        style={{ height }}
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
        {tabs.map(({ id, label, icon, badge, news, mark }) => {
          const said = badge
            ? t("list.unreadCount", { count: badge })
            : news
              ? t("feed.newPosts", { count: news })
              : mark
                ? t(mark === "mention" ? "common.mentionsYou" : "common.unread")
                : null
          return (
            <iOS.Tab
              key={id}
              value={id}
              titleKey={label}
              // The system has no small dot: it is in the icon (native/ios/Tabs.xcassets).
              image={`tab-${icon}${(news && id !== tab) || mark === "unread" ? "-new" : ""}`}
              navigationStack={false}
              {...(badge ? { badge: badge > 99 ? "99+" : badge } : mark === "mention" ? { badge: "@" } : {})}
              {...(said ? { accessibilityLabel: `${label}, ${said}` } : {})}
            >
              <span />
            </iOS.Tab>
          )
        })}
      </iOS.TabView>
    </div>
  )
}
