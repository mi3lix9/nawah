// The Settings page of an address (SPEC of the interface: specs/ui/mock, "Settings"). `at` null is plain /settings, which
// shows Profile beside the list.
import { type ReactNode, useEffect } from "react"
import { NotFoundPane } from "../../app/NotFoundPane.tsx"
import { NEW, privacyKeyOf, type SettingsAt, type SettingsPage } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { FeedSettingsPage } from "../channels/FeedSettings.tsx"
import { FoldersPage } from "../folders/FoldersPage.tsx"
import { ConsentPage } from "../consent/ConsentPage.tsx"
import { BlockedPage, PrivacyPage, WhoPage } from "../privacy/PrivacyPages.tsx"
import { PlacePage, PlacesPage } from "../statusRules/PlacePages.tsx"
import { RulePage } from "../statusRules/RulePage.tsx"
import { RuleSetPage } from "../statusRules/RuleSetPage.tsx"
import { StatusRulesPage } from "../statusRules/StatusRulesPage.tsx"
import { CasePage } from "../reports/CasePage.tsx"
import { MinePage } from "../reports/MinePage.tsx"
import { ReportsPage } from "../reports/ReportsPage.tsx"
import { StickersPage } from "../stickers/StickersPage.tsx"
import { StoriesPage } from "../stories/StoriesPage.tsx"
import { AccountPage } from "./AccountPage.tsx"
import { BotsPage } from "./BotsPage.tsx"
import { CompanyGroupsPage } from "./CompanyGroupsPage.tsx"
import { DeleteAccountPage, NewOwnerPage } from "./DeleteAccountPage.tsx"
import { DevicesPage } from "./DevicesPage.tsx"
import { NotificationsPage } from "./NotificationsPage.tsx"
import { Page } from "./pieces.tsx"
import { ProfilePage } from "./ProfilePage.tsx"
import { WordsPage } from "./WordsPage.tsx"
import { ServerPage, ServerSettingsPage } from "./ServerPages.tsx"
import { pageShown, shownOf } from "./SettingsNav.tsx"
import { AboutPage, KeysPage, LanguagePage } from "./SmallPages.tsx"
import { ThemePage } from "./theme/ThemePage.tsx"

const PAGES: Readonly<Partial<Record<SettingsPage, (at: SettingsAt) => ReactNode>>> = {
  profile: () => <ProfilePage />,
  "status-rules": ({ id, rule }) =>
    id === undefined ? (
      <StatusRulesPage />
    ) : rule === undefined ? (
      <RuleSetPage id={id} />
    ) : (
      <RulePage setId={id} ruleId={rule} />
    ),
  places: ({ id }) => (id === undefined ? <PlacesPage /> : <PlacePage id={id === NEW ? null : id} />),
  notifications: () => <NotificationsPage />,
  theme: () => <ThemePage />,
  language: () => <LanguagePage />,
  folders: () => <FoldersPage />,
  stickers: () => <StickersPage />,
  stories: () => <StoriesPage />,
  feed: () => <FeedSettingsPage />,
  privacy: () => <PrivacyPage />,
  blocked: () => <BlockedPage />,
  ai: () => <ConsentPage />,
  devices: () => <DevicesPage />,
  account: () => <AccountPage />,
  "delete-account": ({ id }) => (id === undefined ? <DeleteAccountPage /> : <NewOwnerPage id={id} />),
  bots: () => <BotsPage />,
  server: () => <ServerPage />,
  "server-settings": () => <ServerSettingsPage />,
  "company-groups": () => <CompanyGroupsPage />,
  "server-words": () => <WordsPage />,
  reports: ({ id }) => (id === undefined ? <ReportsPage /> : <CasePage key={id} id={id} />),
  decisions: () => <MinePage />,
  about: () => <AboutPage />,
  keys: () => <KeysPage />,
}

export const SettingsView = ({ at }: { at: SettingsAt | null }) => {
  const session = useSession()
  const { store, chats } = useSessionState()
  const { me } = store
  const page = shownOf(at?.page ?? null)
  // The old Settings › Status page opens My status instead.
  useEffect(() => {
    if (at?.page === "status") openSheet({ _tag: "Status" })
  }, [at?.page])
  // The app is still starting, or it couldn't: a page opened by its address isn't empty meanwhile.
  if (!me)
    return (
      <Page title={t("tabs.settings")} root state={chats === "failed" ? "failed" : "loading"} onRetry={session.reload}>
        {null}
      </Page>
    )
  if (!pageShown(page, store)) return <NotFoundPane />
  const key = privacyKeyOf(page)
  return key ? <WhoPage k={key} /> : (PAGES[page]?.({ ...at, page }) ?? <NotFoundPane />)
}
