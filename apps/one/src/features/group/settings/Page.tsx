// The frame of every page of Group settings: its name with Back, its button, and what stands in for it while it loads,
// when it didn't, and for someone whose role doesn't allow it.
import { can, type GroupView } from "@nawah/client"
import type { Permission } from "@nawah/contracts"
import type { ReactNode } from "react"
import { useGroupFailed } from "../../../app/loads.ts"
import { back, openGroupSettings } from "../../../app/nav.ts"
import { useShell } from "../../../app/shellContext.ts"
import { iso, t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, Empty, Failed, Icon, KeepLive, PageHeader, RowGroup, SkeletonRows } from "../../../ui/index.ts"
import { MyPhotoButton } from "../../settings/AccountSheet.tsx"
import { useMembersById } from "./PeoplePick.tsx"

export interface PageProps {
  readonly title: string
  /** A page under another one has Back beside the list, too. */
  readonly nested?: boolean
  readonly end?: ReactNode
}

const Head = ({ title, nested = false, end }: PageProps) => {
  const { single } = useShell()
  return (
    <PageHeader
      title={title}
      {...(single || nested ? { onBack: back } : {})}
      end={
        <>
          {end}
          {/* Beside the page it is over the list of pages. On the narrowest phones a button leaves it no room: it is one Back away. */}
          {single ? (
            <span className={end ? "max-[359px]:hidden" : undefined}>
              <MyPhotoButton />
            </span>
          ) : null}
        </>
      }
    />
  )
}

/** Said over what is on screen from before. */
export const Offline = () => {
  const { connection } = useSessionState()
  if (connection !== "offline") return null
  return (
    <p role="status" className="m-0 flex items-center gap-2 rounded-control bg-warn-soft px-3 py-2 text-sub text-ink">
      <Icon name="info" size={18} />
      <span className="min-w-0 flex-1 wrap-anywhere">{t("gs.offline")}</span>
    </p>
  )
}

/** `still`: nothing on it can be pressed, so the keyboard scrolls the page itself. */
export const Page = ({ children, still = false, ...head }: PageProps & { still?: boolean; children: ReactNode }) => (
  <div className="flex min-h-0 flex-1 flex-col">
    <Head {...head} />
    <div
      className="min-h-0 flex-1 overflow-y-auto"
      {...(still ? { tabIndex: 0, role: "region", "aria-label": head.title } : {})}
    >
      <div className="mx-auto flex min-h-full w-full max-w-column flex-col gap-2 px-3 pb-8">
        <KeepLive />
        <Offline />
        {children}
      </div>
    </div>
  </div>
)

/** A page that is one long list and scrolls it itself. */
export const ListPage = ({ children, ...head }: PageProps & { children: ReactNode }) => (
  <div className="flex min-h-0 flex-1 flex-col">
    <Head {...head} />
    {children}
  </div>
)

export const Lead = ({ children }: { children: ReactNode }) => (
  <p className="m-0 px-3 pb-1 text-sub text-pretty wrap-anywhere text-ink-2">{children}</p>
)

export const Loading = ({ label, photo = false }: { label?: string; photo?: boolean }) => (
  <RowGroup>
    <SkeletonRows rows={photo ? 8 : 5} photo={photo} {...(label ? { label } : {})} />
  </RowGroup>
)

/** What a page shows until its own data is there. */
export const Waiting = ({
  failed,
  title,
  retry,
  photo = false,
}: {
  failed: boolean
  title: string
  retry: () => void
  /** What comes is people. */
  photo?: boolean
}) => (failed ? <Failed title={title} onRetry={retry} /> : <Loading photo={photo} />)

/** While the Group itself isn't here. */
export const WaitingGroup = ({
  groupId,
  title,
  photo = false,
}: {
  groupId: string
  title?: string
  photo?: boolean
}) => <Waiting photo={photo} {...useGroupFailed(groupId)} title={title ?? t("gs.messagesFailed")} />

/** Who can change what I may not: the owner by name, once the Members are known. */
export const useWhoCan = (view: GroupView) => {
  const [owner] = useMembersById(view, [view.group.ownerId]).rows
  return owner ? t("gs.ownerCan", { name: iso(owner.name) }) : t("gs.anAdmin")
}

/** For a page I can read but not change. */
export const LookOnly = ({ view }: { view: GroupView }) => {
  const who = useWhoCan(view)
  return (
    <p className="m-0 flex items-center gap-2 rounded-control bg-field px-3 py-2 text-sub text-ink">
      <Icon name="lock" size={18} className="text-ink-2" />
      <span className="min-w-0 flex-1 wrap-anywhere">{t("gs.lookOnly", { who })}</span>
    </p>
  )
}

/** A link led here, but my role doesn't: what it needs and who can give it. */
export const Denied = ({ view, title, flag }: { view: GroupView; title: string; flag: Permission }) => {
  const who = useWhoCan(view)
  return (
    <Page title={title}>
      <Empty
        icon="lock"
        title={t("gs.needsTitle")}
        text={t("gs.needs", { flag: t(`perm.flag.${flag}`), who })}
        action={<Button onClick={() => openGroupSettings(view.group.id, "members")}>{t("gs.seeMembers")}</Button>}
      />
    </Page>
  )
}

export const allowed = (view: GroupView, flag: Permission) => can(view.myPermissions, flag)
