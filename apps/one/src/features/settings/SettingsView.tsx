// Port of apps/web/src/features/settings/view.ts (SettingsView): one Settings page (SPEC §10.3); page null is the bare
// /settings, which shows Profile beside the list. Native: a pushed screen, its title in the native header.
import { privacyKeyOf, settingsHref, type SettingsPage, underSecurity } from "../../app/nav.ts"
import { BlockedPage, ContactsPage, PrivacyKeyPage, PrivacySections } from "../privacy/PrivacyPages.tsx"
import { NotFoundPane } from "../../app/NotFoundPane.tsx"
import { ScreenTitle } from "../../app/ScreenTitle.tsx"
import { openSheet } from "../../app/ui.ts"
import { useEffect } from "react"
import { type AllKey, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon } from "../../ui/index.ts"
import { useMePageLoad } from "./data.ts"
import { BotsPage, ComputersPage, LanguagePage, SecurityPage } from "./pages.tsx"
import { RowLink } from "./parts.tsx"
import { ProfilePage } from "./ProfilePage.tsx"
import { pageShown, shownOf, titleOf } from "./SettingsNav.tsx"
import { ThemePage } from "./ThemePage.tsx"
import { FoldersPage } from "../folders/FoldersPage.tsx"
import { FeedSettingsPage } from "../channels/FeedSettings.tsx"
import { StickersPage } from "../stickers/StickersPage.tsx"
import { StoriesPage } from "../stories/StoriesPage.tsx"
import { StatusRulesPage } from "../statusRules/StatusRulesPage.tsx"
import { PlacesPage } from "../statusRules/PlaceSheets.tsx"

const web = process.env.ONE_PLATFORM === "web"

/** The one line under each page's title. */
const ABOUT: Partial<Record<SettingsPage, AllKey>> = {
  chat: "aboutChat",
  folders: "folders.about",
  feed: "feed.about",
  stickers: "stickers.about",
  language: "aboutLanguage",
  computers: "aboutComputers",
  bots: "aboutBots",
  security: "privacy.about",
  contacts: "contacts.about",
  blocked: "blocked.hint",
  stories: "story.settingsAbout",
  "status-rules": "rules.about",
  places: "rules.placesAbout",
}

export const SettingsView = ({ page }: { page: SettingsPage | null }) => {
  useMePageLoad()
  // The old Settings › Status page opens Set a status instead (web App.ts ChangedRoute).
  useEffect(() => {
    if (page === "status") openSheet({ _tag: "Status" })
  }, [page])
  const { me, server } = useSessionState().store
  const shown = shownOf(page)
  if (!me)
    return (
      <p role="status" className="p-6 text-sm text-[var(--muted)]">
        {t("common.loading")}
      </p>
    )
  if (!pageShown(shown, server)) return <NotFoundPane />
  const about = ABOUT[shown]
  return (
    <section aria-label={titleOf(shown)} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
      <ScreenTitle title={titleOf(shown)} />
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 pt-4 pb-10 md:px-10 md:pt-10">
        {web ? (
          <header className="flex items-start gap-2 border-b border-[var(--rule)] pb-5">
            <RowLink
              href={
                underSecurity(shown)
                  ? settingsHref("security")
                  : shown === "places"
                    ? settingsHref("status-rules")
                    : settingsHref()
              }
              aria-label={
                underSecurity(shown) ? t("privacy.title") : shown === "places" ? t("rules.title") : t("backToSettings")
              }
              className={cn(
                "-ms-2 rounded-md p-2 hover:bg-[var(--hover)]",
                !underSecurity(shown) && shown !== "places" && "md:hidden",
              )}
            >
              <Icon name="back" size={20} />
            </RowLink>
            <div className="min-w-0">
              <h2 className="text-xl font-semibold tracking-tight md:text-2xl">{titleOf(shown)}</h2>
              {about ? <p className="mt-1 text-sm text-[var(--muted)]">{t(about)}</p> : null}
            </div>
          </header>
        ) : about ? (
          <p className="text-sm text-[var(--muted)]">{t(about)}</p>
        ) : null}
        {shown === "profile" || shown === "status" ? (
          <ProfilePage me={me} />
        ) : shown === "status-rules" ? (
          <StatusRulesPage />
        ) : shown === "places" ? (
          <PlacesPage />
        ) : shown === "stories" ? (
          <StoriesPage />
        ) : shown === "chat" ? (
          <ThemePage />
        ) : shown === "folders" ? (
          <FoldersPage />
        ) : shown === "stickers" ? (
          <StickersPage />
        ) : shown === "feed" ? (
          <FeedSettingsPage />
        ) : shown === "language" ? (
          <LanguagePage />
        ) : shown === "computers" ? (
          <ComputersPage />
        ) : shown === "bots" ? (
          <BotsPage />
        ) : shown === "contacts" ? (
          <ContactsPage />
        ) : shown === "blocked" ? (
          <BlockedPage />
        ) : privacyKeyOf(shown) ? (
          <PrivacyKeyPage key={shown} k={privacyKeyOf(shown)!} />
        ) : (
          <>
            <PrivacySections />
            <SecurityPage />
          </>
        )}
      </div>
    </section>
  )
}
