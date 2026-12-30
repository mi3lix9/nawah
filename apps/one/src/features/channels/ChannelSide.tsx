// About a Channel, in the side pane: what it is and what it is to me; for its admins its settings, each on a page of its own.
import { amChannelAdmin, canReport, channelMuted } from "@nawah/client"
import type { Channel, ChannelRow } from "@nawah/contracts"
import { useState } from "react"
import { back, channelHref, type ChannelPage, openSide, quitPage } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Confirm, Empty, Failed, Row, RowGroup, Section, SkeletonRows, Tiles, useToast } from "../../ui/index.ts"
import { copyHandle, Hero } from "../profile/PersonProfile.tsx"
import { openReport } from "../reports/open.ts"
import { ChannelAvatar } from "../shell/avatars.tsx"
import { EditPage } from "./side/EditPage.tsx"
import { GroupsPage } from "./side/GroupsPage.tsx"
import { InvitePage } from "./side/InvitePage.tsx"
import { SubscribersPage } from "./side/SubscribersPage.tsx"
import { TopicsPage } from "./side/TopicsPage.tsx"
import { copyLink, subscribersLabel, useChannel, useChannelActions } from "./data.ts"
import { HandChannel } from "./HandChannel.tsx"
import { SidePage } from "./SidePage.tsx"

const go = (page: ChannelPage) => () => openSide({ _tag: "channel", page })

export const ChannelSide = ({ channelId, page }: { channelId: string; page: ChannelPage }) => {
  const { row, channel, missing, failed, retry } = useChannel(channelId)
  if (!channel)
    return (
      <SidePage title={t("ch.about")}>
        {failed ? (
          <Failed title={t("ch.failed")} onRetry={retry} />
        ) : missing ? (
          <Empty icon="megaphone" title={t("ch.failed")} />
        ) : (
          <SkeletonRows rows={5} />
        )}
      </SidePage>
    )
  // The other pages are the admins': a link to one shows anybody else what they may see.
  if (page !== "about" && amChannelAdmin(row))
    switch (page) {
      case "edit":
        return <EditPage channel={channel} />
      case "topics":
        return <TopicsPage channel={channel} />
      case "subscribers":
        return <SubscribersPage channel={channel} owner={row?.membership?.role === "owner"} />
      case "invite":
        return <InvitePage channel={channel} />
      case "groups":
        return <GroupsPage channel={channel} />
      case "handover":
        if (row?.membership?.role === "owner")
          return (
            <SidePage title={t("ch.handover")} deep>
              <HandChannel channelId={channel.id} onDone={back} />
            </SidePage>
          )
    }
  return <About channel={channel} row={row} />
}

const About = ({ channel, row }: { channel: Channel; row: ChannelRow | null }) => {
  const session = useSession()
  const { connection, store } = useSessionState()
  const toast = useToast()
  const act = useChannelActions()
  const [asking, setAsking] = useState(false)
  /** A switch that didn't save says so in its row. */
  const [failed, setFailed] = useState<"signPosts" | "comments" | null>(null)
  const offline = connection === "offline"
  const admin = amChannelAdmin(row)
  const member = row?.membership ?? null
  const muted = row ? channelMuted(row, Date.now()) : false
  const mute = () => void act.mute(channel.id, muted ? null : "forever").catch(() => {})
  const set = (key: "signPosts" | "comments", on: boolean) => {
    setFailed(null)
    void act.update(channel, { [key]: on }).catch(() => setFailed(key))
  }
  const flag = (key: "signPosts" | "comments") => ({
    on: channel[key],
    disabled: offline,
    onToggle: (on: boolean) => set(key, on),
    ...(failed === key ? { error: t("ch.notSaved"), onRetry: () => set(key, !channel[key]) } : {}),
  })
  return (
    <SidePage title={t(admin ? "channel.settings" : "ch.about")}>
      <Hero
        photo={<ChannelAvatar channel={channel} size={92} />}
        name={channel.name}
        sub={
          <>
            {t("channel.one")} · {subscribersLabel(channel)}
          </>
        }
      />
      {channel.about ? (
        <p dir="auto" className="-mt-3 mb-1 px-4 text-center! text-sub text-balance wrap-anywhere text-ink select-text">
          {channel.about}
        </p>
      ) : null}
      <Tiles
        tiles={[
          ...(admin
            ? [{ icon: "userPlus" as const, label: t("ch.invite"), onClick: go("invite") }]
            : member
              ? [
                  {
                    icon: muted ? ("bell" as const) : ("bellOff" as const),
                    label: t(muted ? "channel.unmute" : "channel.mute"),
                    onClick: mute,
                  },
                ]
              : [
                  { icon: "plus" as const, label: t("prof.add"), main: true, onClick: () => act.startJoin(channel.id) },
                ]),
          {
            icon: "search",
            label: t("ch.searchTile"),
            onClick: () => openSheet({ _tag: "SearchChannel", channelId: channel.id }),
          },
          ...(channel.handle
            ? [{ icon: "link" as const, label: t("ch.links"), onClick: () => copyLink(channelHref(channel.id), toast) }]
            : []),
        ]}
      />
      {admin ? (
        <>
          <RowGroup>
            <Row icon="edit" label={t("ch.edit")} onClick={go("edit")} />
            <Row icon="lock" label={t("ch.whoJoins")} value={t(`channel.${channel.visibility}`)} onClick={go("edit")} />
          </RowGroup>
          <Section title={t("ch.posts")}>
            <RowGroup>
              <Row
                icon="tag"
                label={t("channel.topics")}
                value={String(channel.topics.length)}
                onClick={go("topics")}
              />
              <Row icon="user" label={t("channel.signPosts")} sub={t("ch.signSub")} {...flag("signPosts")} />
              <Row icon="chat" label={t("channel.commentsOn")} sub={t("ch.commentsSub")} {...flag("comments")} />
            </RowGroup>
          </Section>
          <Section title={t("ch.people")}>
            <RowGroup>
              <Row
                icon="users"
                label={t("ch.subscribers")}
                value={channel.subscriberCount.toLocaleString("en")}
                onClick={go("subscribers")}
              />
              <Row icon="userPlus" label={t("channel.inviteLink")} onClick={go("invite")} />
              <Row icon="home" label={t("ch.groups")} onClick={go("groups")} />
            </RowGroup>
          </Section>
        </>
      ) : channel.handle ? (
        <RowGroup>
          <Row
            icon="copy"
            label={t("prof.handle")}
            value={iso(`@${channel.handle}`)}
            flat
            onClick={() => copyHandle(channel.handle!, toast)}
          />
        </RowGroup>
      ) : null}
      {member ? (
        <Section title={t("ch.forMe")}>
          <RowGroup>
            <Row
              icon="panel"
              label={t("channel.showIn")}
              value={t(`channel.in.${member.showIn}`)}
              onClick={() => openSheet({ _tag: "ShowIn", channelId: channel.id, join: false })}
            />
            {channel.topics.length > 0 ? (
              <Row
                icon="tag"
                label={t("ch.topicsMine")}
                value={member.topics === null ? t("ch.allTopics") : String(member.topics.length)}
                onClick={() => openSheet({ _tag: "FollowTopics", channelId: channel.id })}
              />
            ) : null}
            {admin ? <Row icon="bellOff" label={t("channel.mute")} on={muted} onToggle={mute} /> : null}
          </RowGroup>
        </Section>
      ) : null}
      {member?.role !== "owner" && canReport(store) ? (
        <RowGroup className="mt-2">
          <Row
            icon="flag"
            tone="danger"
            label={t("report.do")}
            onClick={() => openReport({ kind: "channel", id: channel.id })}
          />
        </RowGroup>
      ) : null}
      {member?.role === "owner" ? (
        <RowGroup className="mt-2">
          {/* A server that can't delete accounts can't hand a Channel over either. */}
          {store.server.accountDeletion ? (
            <Row icon="userCheck" label={t("ch.handover")} onClick={go("handover")} />
          ) : null}
          <Row
            icon="trash"
            tone="danger"
            label={t("channel.delete")}
            disabled={offline}
            onClick={() => setAsking(true)}
          />
        </RowGroup>
      ) : member ? (
        <RowGroup className="mt-2">
          <Row
            icon="logout"
            tone="danger"
            label={t("channel.leave")}
            onClick={() => {
              act.leave(channel.id)
              quitPage()
            }}
          />
        </RowGroup>
      ) : null}
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("ch.deleteTitle", { name: channel.name })}
        text={t("ch.deleteText", { count: channel.subscriberCount })}
        action={t("channel.delete")}
        icon="trash"
        onConfirm={() =>
          void session.call("channels.delete", { channelId: channel.id }).then(
            () => {
              toast(t("ch.deleted"))
              quitPage()
            },
            (e: Error) => toast(e.message),
          )
        }
      />
    </SidePage>
  )
}
