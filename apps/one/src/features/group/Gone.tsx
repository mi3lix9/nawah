// A Group or a Room that isn't there for me: why, and where to go from here.
import { type GroupView, orderedRooms } from "@nawah/client"
import { back, goHome, openGroupSettings, replace, roomHref } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { t } from "../../i18n.ts"
import { Button, Empty, PageHeader } from "../../ui/index.ts"
import { BackPill, TopBar } from "../conversation/topbar.tsx"

const Top = () => (useShell().single ? <PageHeader title="" onBack={back} /> : null)

export const GroupGone = () => (
  <>
    <Top />
    <Empty
      icon="users"
      title={t("gs.groupNotFound")}
      text={t("gs.groupNotFoundText")}
      action={
        <Button variant="main" onClick={goHome}>
          {t("gs.backToChats")}
        </Button>
      }
    />
  </>
)

/** On the glass a chat's notes stand on, under the bar a chat has. */
export const RoomClosed = ({ view }: { view: GroupView }) => {
  const first = orderedRooms(view)[0]?.room
  return (
    <>
      <TopBar
        back={<BackPill />}
        title={<h1 className="m-0 min-w-0 truncate px-1 text-name font-semibold">{t("gs.roomClosed")}</h1>}
        actions={null}
      />
      <div className="glass m-auto max-w-[calc(100%-24px)] rounded-sheet">
        <Empty
          icon="lock"
          title={t("gs.roomClosed")}
          text={t("gs.roomClosedText")}
          action={
            <div className="flex flex-col gap-2">
              {first ? (
                <Button variant="main" onClick={() => void replace(roomHref(view.group.id, first.id))}>
                  {t("gs.goTo", { room: first.name })}
                </Button>
              ) : null}
              <Button onClick={() => openGroupSettings(view.group.id, "members")}>{t("gs.seeMembers")}</Button>
            </div>
          }
        />
      </div>
    </>
  )
}
