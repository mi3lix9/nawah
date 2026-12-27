import { topicLabel } from "@nawah/client"
import type { Channel } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { groupHref, navigate } from "../../../app/nav.ts"
import { openSheet, useUi } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { hold, useHeld } from "../../../session/held.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, Failed, Row, RowGroup, SkeletonRows } from "../../../ui/index.ts"
import { GroupAvatar } from "../../shell/avatars.tsx"
import { Lead, SidePage } from "../SidePage.tsx"

interface Shown {
  readonly groupId: string
  readonly groupName: string
  readonly topicIds: ReadonlyArray<string> | null
}

export const GroupsPage = ({ channel }: { channel: Channel }) => {
  const session = useSession()
  const { store } = useSessionState()
  const held = useHeld()
  const [list, setList] = useState<ReadonlyArray<Shown> | null | "failed">(null)
  const [tries, setTries] = useState(0)
  /** Comes back from the sheet with one more. */
  const asking = useUi((u) => u.sheet?._tag === "ShowInGroup")
  useEffect(() => {
    if (asking) return
    let live = true
    session.call("channels.links", { channelId: channel.id }).then(
      (l) => live && setList(l),
      () => live && setList((was) => (Array.isArray(was) ? was : "failed")),
    )
    return () => {
      live = false
    }
  }, [session, channel.id, tries, asking])
  const shown = (Array.isArray(list) ? (list as ReadonlyArray<Shown>) : []).filter(
    (l) => !held.has(`link:${channel.id}:${l.groupId}`),
  )
  const topicsOf = (ids: ReadonlyArray<string> | null) =>
    ids === null
      ? t("channel.allTopics")
      : channel.topics
          .filter((x) => ids.includes(x.id))
          .map(topicLabel)
          .join(", ")
  const photoOf = (id: string) => {
    const row = store.home.find((r) => r.type === "group" && r.group.id === id)
    return row?.type === "group" ? row.group : null
  }
  const unlink = (link: Shown) => {
    hold(session, {
      key: `link:${channel.id}:${link.groupId}`,
      text: t("ch.unlinked", { name: iso(link.groupName) }),
      send: () =>
        session
          .call("channels.unlink", { channelId: channel.id, groupId: link.groupId as never })
          .then(() => setList((l) => (Array.isArray(l) ? l.filter((x: Shown) => x.groupId !== link.groupId) : l))),
    })
  }
  return (
    <SidePage
      title={t("ch.groups")}
      deep
      foot={
        <Button variant="main" wide onClick={() => openSheet({ _tag: "ShowInGroup", channelId: channel.id })}>
          {t("ch.showInGroup")}
        </Button>
      }
    >
      <Lead>{t("ch.groupsText")}</Lead>
      {list === null ? (
        <SkeletonRows rows={2} />
      ) : list === "failed" ? (
        <Failed onRetry={() => setTries((n) => n + 1)} />
      ) : (
        <RowGroup>
          {shown.length === 0 ? <Row icon="home" label={t("ch.groupsNone")} /> : null}
          {shown.map((l) => (
            <Row
              key={l.groupId}
              lead={
                <GroupAvatar
                  group={
                    photoOf(l.groupId) ?? { id: l.groupId as never, name: l.groupName as never, photoUpdatedAt: null }
                  }
                  size={36}
                />
              }
              label={<bdi>{l.groupName}</bdi>}
              sub={topicsOf(l.topicIds)}
              flat
              // A Group I'm not in shows its name alone.
              {...(photoOf(l.groupId) ? { onClick: () => void navigate(groupHref(l.groupId)) } : {})}
              end={
                <Button aria-label={`${t("ch.unlink")}: ${l.groupName}`} onClick={() => unlink(l)}>
                  {t("ch.unlink")}
                </Button>
              }
            />
          ))}
        </RowGroup>
      )}
    </SidePage>
  )
}
