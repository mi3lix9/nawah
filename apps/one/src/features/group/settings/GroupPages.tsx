// The page of Group settings an address names. A page my role doesn't open says what it needs.
import type { GroupView } from "@nawah/client"
import type { AppRoute } from "../../../app/nav.ts"
import { useShell } from "../../../app/shellContext.ts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { AboutPage } from "./AboutPage.tsx"
import { BannedPage } from "./BannedPage.tsx"
import { BotsPage } from "./BotsPage.tsx"
import { ConnectionPage, ConnectionsPage } from "./ConnectionsPage.tsx"
import { GroupNav } from "./GroupNav.tsx"
import { HandoverPage } from "./HandoverPage.tsx"
import { InvitePage } from "./InvitePage.tsx"
import { MembersPage } from "./MembersPage.tsx"
import { MessagesPage } from "./MessagesPage.tsx"
import { allowed, Denied, Page, WaitingGroup } from "./Page.tsx"
import { entryOf, opens } from "./pagesList.ts"
import { ReportsPage } from "./ReportsPage.tsx"
import { RoomAccessPage } from "./RoomAccessPage.tsx"
import { RoomCanPage } from "./RoomCanPage.tsx"
import { RoomPage } from "./RoomPage.tsx"
import { RoomsPage } from "./RoomsPage.tsx"
import { RolePage } from "./RolePage.tsx"
import { RolesPage } from "./RolesPage.tsx"
import { StickersPage } from "./StickersPage.tsx"
import { SummariesPage } from "./SummariesPage.tsx"
import { TasksPage } from "./TasksPage.tsx"
import { TemplatesPage } from "./TemplatesPage.tsx"

type Route = Extract<AppRoute, { _tag: "GroupSettings" }>

export const GroupPages = ({ route }: { route: Route }) => {
  const { store } = useSessionState()
  const { single } = useShell()
  const view = store.groups[route.groupId]
  if (route.page === null && single) return <GroupNav groupId={route.groupId} />
  const page = route.page ?? "members"
  const entry = entryOf(page)
  if (!view)
    return (
      <Page title={entry ? t(entry.label) : t("gs.settings")}>
        <WaitingGroup
          groupId={route.groupId}
          {...(page === "members" ? { title: t("gs.membersFailed"), photo: true } : {})}
        />
      </Page>
    )
  if (entry?.needs && !opens(view, entry)) return <Denied view={view} title={t(entry.label)} flag={entry.needs} />
  return <Draw view={view} route={{ ...route, page }} />
}

const Draw = ({ view, route }: { view: GroupView; route: Route }) => {
  const { id, part } = route
  switch (route.page) {
    case "roles":
      return id ? <RolePage view={view} roleId={id} /> : <RolesPage view={view} />
    case "invite":
      return <InvitePage view={view} />
    case "banned":
      return <BannedPage view={view} />
    case "rooms":
      if (part !== null && !allowed(view, "ManageRoles"))
        return <Denied view={view} title={t(part === "can" ? "gs.roomCan" : "gs.whoSeesRow")} flag="ManageRoles" />
      return part === "access" ? (
        <RoomAccessPage key={id} view={view} roomId={id!} />
      ) : part === "can" ? (
        <RoomCanPage key={id} view={view} scope={{ kind: "room", id: id as never }} />
      ) : id ? (
        <RoomPage view={view} roomId={id} />
      ) : (
        <RoomsPage view={view} />
      )
    case "sections":
      return allowed(view, "ManageRoles") ? (
        <RoomCanPage key={id} view={view} scope={{ kind: "section", id: id as never }} />
      ) : (
        <Denied view={view} title={t("gs.roomCan")} flag="ManageRoles" />
      )
    case "reports":
      return <ReportsPage view={view} />
    case "messages":
      return <MessagesPage view={view} />
    case "bots":
      return <BotsPage view={view} />
    case "summaries":
      return <SummariesPage view={view} />
    case "tasks":
      return <TasksPage view={view} />
    case "templates":
      return <TemplatesPage view={view} />
    case "connections":
      if (id === null) return <ConnectionsPage view={view} />
      return allowed(view, "ManageGroup") ? (
        <ConnectionPage view={view} id={id} />
      ) : (
        <Denied view={view} title={t("gs.connections")} flag="ManageGroup" />
      )
    case "about":
      return <AboutPage view={view} />
    case "stickers":
      return <StickersPage view={view} />
    case "handover":
      return <HandoverPage view={view} />
    default:
      return <MembersPage view={view} />
  }
}
