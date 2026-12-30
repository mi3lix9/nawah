// Settings › Account › Delete my account, and `/delete-account`: what goes, what stays, a new owner for what I own with
// others, then my password. The server asks for both again (specs/account-deletion/SPEC.md).
import type { DeletionPlan } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { newOwnerHref, replace, settingsHref } from "../../app/nav.ts"
import { useGroupFailed, useGroupLoad } from "../../app/loads.ts"
import { iso, t } from "../../i18n.ts"
import { useAuth, useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Empty, Field, Row, RowGroup, Section, Sheet } from "../../ui/index.ts"
import { HandChannel } from "../channels/HandChannel.tsx"
import { useChannel } from "../channels/data.ts"
import { HandoverPage } from "../group/settings/HandoverPage.tsx"
import { Page as GroupPage, Waiting } from "../group/settings/Page.tsx"
import { DeletionFacts } from "./deletionFacts.tsx"
import type { Loaded } from "./load.ts"
import { Lead, Page, useOffline } from "./pieces.tsx"

/** Asked anew on every visit: a Group may have got its new owner a moment ago. */
const usePlan = () => {
  const session = useSession()
  const online = useSessionState().connection !== "offline"
  const [plan, setPlan] = useState<DeletionPlan | null>(null)
  const [state, setState] = useState<Loaded>("loading")
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    let live = true
    session.call("me.deletionPlan", {}).then(
      (next) => {
        if (!live) return
        setPlan(next)
        setState("ready")
      },
      () => live && setState((s) => (s === "ready" ? s : "failed")),
    )
    return () => {
      live = false
    }
  }, [session, turn, online])
  const retry = () => {
    setState("loading")
    setTurn((n) => n + 1)
  }
  return { plan, state, retry, again: () => setTurn((n) => n + 1) }
}

export const DeleteAccountPage = () => {
  const { plan, state, retry, again } = usePlan()
  const offline = useOffline()
  const [asking, setAsking] = useState(false)
  const waiting = plan?.handOver ?? []
  return (
    <Page title={t("del.title")} state={state} onRetry={retry}>
      <Lead>{t("del.lead")}</Lead>
      {waiting.length > 0 ? (
        <Section title={t("del.first")} hint={t("del.firstHint")}>
          <RowGroup>
            {waiting.map((o) => (
              <Row
                key={o.id}
                icon={o.kind === "group" ? "users" : "megaphone"}
                label={<bdi>{o.name}</bdi>}
                sub={t("del.ownerSub")}
                href={newOwnerHref(o.id)}
              />
            ))}
          </RowGroup>
        </Section>
      ) : null}
      <DeletionFacts goes={plan?.goes ?? []} />
      <div className="py-2">
        <Button variant="danger" wide disabled={offline || waiting.length > 0} onClick={() => setAsking(true)}>
          {t("del.title")}
        </Button>
      </div>
      <PasswordSheet open={asking} onClose={() => setAsking(false)} onOwned={again} />
    </Page>
  )
}

const PasswordSheet = ({
  open,
  onClose,
  onOwned,
}: {
  open: boolean
  onClose: () => void
  /** Something needs a new owner since the page looked. */
  onOwned: () => void
}) => {
  const { deleteAccount } = useAuth()
  const offline = useOffline()
  const [password, setPassword] = useState("")
  const [show, setShow] = useState(false)
  const [wrong, setWrong] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const close = () => {
    setPassword("")
    setShow(false)
    setWrong(null)
    onClose()
  }
  const go = () => {
    if (busy || offline) return
    if (password === "") return setWrong(t("enterCurrentPassword"))
    setBusy(true)
    // When it worked, this page is gone with the session.
    deleteAccount({ password }).catch((e: Error & { code?: string }) => {
      setBusy(false)
      setWrong(e.code === "wrong-password" ? t("password.wrong") : e.message)
      if (e.code === "needs-owner") onOwned()
    })
  }
  return (
    <Sheet
      open={open}
      onCancel={close}
      label={t("del.sure")}
      title={t("del.sure")}
      className="md:max-w-110"
      foot={
        <>
          <Button variant="danger" wide busy={busy} disabled={offline} onClick={go}>
            {t("del.do")}
          </Button>
          <Button wide disabled={busy} onClick={close}>
            {t("common.cancel")}
          </Button>
        </>
      }
    >
      <form
        aria-label={t("del.sure")}
        className="flex flex-col gap-3 px-3 pb-2"
        onSubmit={(e) => {
          e.preventDefault()
          go()
        }}
      >
        <Lead className="px-1">{t("del.sureText")}</Lead>
        <Field
          label={t("password.now")}
          type={show ? "text" : "password"}
          autoComplete="current-password"
          data-autofocus=""
          value={password}
          onChange={(v) => {
            setPassword(v)
            setWrong(null)
          }}
          error={wrong}
        />
        <RowGroup className="bg-field">
          <Row icon="eye" label={t("password.show")} on={show} onToggle={setShow} />
        </RowGroup>
        <button type="submit" tabIndex={-1} aria-hidden="true" className="hidden" />
      </form>
    </Sheet>
  )
}

const done = settingsHref("delete-account")

/** `/settings/delete-account/<id>`: who takes over this Group or Channel. */
export const NewOwnerPage = ({ id }: { id: string }) =>
  id.startsWith("ch_") ? <ChannelOwner channelId={id} /> : <GroupOwner groupId={id} />

const GroupOwner = ({ groupId }: { groupId: string }) => {
  const { missing } = useGroupLoad(groupId)
  const failure = useGroupFailed(groupId)
  const view = useSessionState().store.groups[groupId]
  if (view) return <HandoverPage view={view} title={t("del.newOwner", { name: iso(view.group.name) })} next={done} />
  return (
    <GroupPage title={t("gs.handover")} nested>
      {missing ? (
        <Empty icon="lock" title={t("del.gonePlace")} />
      ) : (
        <Waiting photo {...failure} title={t("gs.membersFailed")} />
      )}
    </GroupPage>
  )
}

const ChannelOwner = ({ channelId }: { channelId: string }) => {
  const { row, channel, missing, failed, retry } = useChannel(channelId)
  const owner = row?.membership?.role === "owner"
  return (
    <GroupPage title={channel ? t("del.newOwner", { name: iso(channel.name) }) : t("ch.handover")} nested>
      {channel && owner ? (
        <HandChannel channelId={channelId} onDone={() => void replace(done)} />
      ) : channel || missing ? (
        <Empty icon="lock" title={t("del.gonePlace")} />
      ) : (
        <Waiting photo failed={failed} title={t("ch.failed")} retry={retry} />
      )}
    </GroupPage>
  )
}
