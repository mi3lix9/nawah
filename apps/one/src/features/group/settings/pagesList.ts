// Group settings' pages in the order of their list, and which of them my role opens.
import { can, connectionsOn, type GroupView, isHomeGroup, type Store, summariesOn } from "@nawah/client"
import type { Permission } from "@nawah/contracts"
import type { GroupPage } from "../../../app/route.ts"
import type { AllKey } from "../../../i18n.ts"
import type { IconName } from "../../../ui/index.ts"

export interface PageEntry {
  readonly page: GroupPage
  readonly icon: IconName
  readonly label: AllKey
  readonly sub?: AllKey
  /** The permission it needs. */
  readonly needs?: Permission
  /** Or this one instead. */
  readonly orNeeds?: Permission
  /** The server has it. */
  readonly on?: (store: Store) => boolean
}

export const PAGES: ReadonlyArray<{ readonly title: AllKey; readonly pages: ReadonlyArray<PageEntry> }> = [
  {
    title: "gs.people",
    pages: [
      { page: "members", icon: "users", label: "gs.members" },
      { page: "roles", icon: "shield", label: "gs.roles" },
      { page: "invite", icon: "link", label: "gs.inviteLink", needs: "CreateInvites", orNeeds: "ManageGroup" },
      { page: "banned", icon: "ban", label: "gs.banned", needs: "BanMembers" },
      {
        page: "reports",
        icon: "flag",
        label: "report.screen",
        needs: "ManageMessages",
        on: (s) => s.reports?.open === true,
      },
    ],
  },
  {
    title: "gs.rooms",
    pages: [
      { page: "rooms", icon: "hash", label: "gs.rooms" },
      { page: "messages", icon: "info", label: "gs.messages", sub: "gs.messagesSub", needs: "ManageGroup" },
    ],
  },
  {
    title: "gs.bots",
    pages: [
      { page: "bots", icon: "bot", label: "gs.bots", needs: "ManageBots" },
      { page: "summaries", icon: "bullets", label: "gs.summaries", sub: "gs.summariesSub", on: summariesOn },
      { page: "tasks", icon: "clock", label: "gs.tasks", sub: "gs.tasksSub", needs: "ManageGroup" },
      { page: "templates", icon: "file", label: "gs.templates", sub: "gs.templatesSub", needs: "ManageGroup" },
      { page: "connections", icon: "globe", label: "gs.connections", sub: "gs.connectionsSub", on: connectionsOn },
    ],
  },
  {
    title: "gs.thisGroup",
    pages: [
      { page: "about", icon: "edit", label: "gs.about", needs: "ManageGroup" },
      { page: "stickers", icon: "smile", label: "gs.stickers", needs: "ManageStickers" },
    ],
  },
]

export const opens = (view: GroupView, p: PageEntry) =>
  !p.needs || can(view.myPermissions, p.needs) || (p.orNeeds !== undefined && can(view.myPermissions, p.orNeeds))

export const entryOf = (page: GroupPage): PageEntry | undefined =>
  PAGES.flatMap((x) => x.pages).find((x) => x.page === page)

/** What the list shows me; `find` keeps what has those words in it. */
export const pagesFor = (view: GroupView, store: Store, find: string, say: (key: AllKey) => string) => {
  const q = find.trim().toLowerCase()
  return PAGES.map(({ title, pages }) => ({
    title,
    pages: pages.filter(
      (p) =>
        opens(view, p) &&
        (!p.on || p.on(store)) &&
        (q === "" || [p.label, ...(p.sub ? [p.sub] : [])].some((k) => say(k).toLowerCase().includes(q))),
    ),
  })).filter((x) => x.pages.length > 0)
}

export const isOwner = (view: GroupView) => (view.group.ownerId as string) === view.me.memberId

/** A company's main Group: nobody leaves by themselves. */
export const mayLeave = (view: GroupView, store: Store) => !isOwner(view) && !isHomeGroup(store, view.group.id)
