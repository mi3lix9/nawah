// Over the message bar in a new person's first chats: "Say hi" while they have said nothing there, their invite link
// while a Group has only them, and after the first message, once, whether to notify them.
import { can, groupOfConversation } from "@nawah/client"
import { type ReactNode, useEffect, useState } from "react"
import { One } from "one"
import { canPush, lookAtPush, type PushAnswer, pushState, turnOnPush } from "../../app/push"
import { getUi, openSheet, setDraft, setUi, useUi } from "../../app/ui.ts"
import { useVisible } from "../../app/visible.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Icon, IconButton, type IconName, Sheet } from "../../ui/index.ts"
import { newGroupOf } from "../group/GroupStart.tsx"
import { focusComposer, submitDraft } from "../conversation/composer/send.ts"
import { firstStep } from "./firstStep.ts"
import { Steps } from "./Steps.tsx"

const phone = process.env.ONE_PLATFORM !== "web"

const Ask = ({
  icon,
  title,
  text,
  alert,
  children,
}: {
  icon: IconName
  title: string
  text: string
  alert?: boolean
  children: ReactNode
}) => (
  <section
    aria-label={title}
    {...(alert ? { role: "alert" as const } : {})}
    className="glass flex items-start gap-3 rounded-card p-4"
  >
    <Icon name={icon} size={22} className="mt-0.5 text-accent-text" />
    <div className="flex min-w-0 flex-1 flex-col">
      <strong className="text-body font-semibold">{title}</strong>
      <p className="m-0 text-sub text-ink-2">{text}</p>
      <div className="flex flex-wrap gap-2 pt-3">{children}</div>
    </div>
  </section>
)

/** `null`: the question. Then what the browser said. */
const Notify = ({ me }: { me: string }) => {
  const session = useSession()
  const [answer, setAnswer] = useState<PushAnswer | null>(() => (pushState() === "blocked" ? "blocked" : null))
  // Back from the phone's settings, where they may have been allowed.
  const visible = useVisible()
  useEffect(() => {
    if (!phone || !visible || answer !== "blocked") return
    void lookAtPush().then(() => {
      if (pushState() === "on") turnOn()
    })
  }, [visible, answer])
  const [busy, setBusy] = useState(false)
  const [how, setHow] = useState(false)
  const [still, setStill] = useState(false)
  const done = () => setUi({ notifyAsked: me })
  const turnOn = () => {
    setBusy(true)
    void turnOnPush(session).then((said) => {
      setBusy(false)
      if (said === "later") return done()
      setAnswer(said)
      if (said === "on") setUi({ pushFor: me })
      if (said === "on") setHow(false)
      setStill(said === "blocked")
    })
  }
  if (answer === "on")
    return (
      <div role="status" className="glass mx-auto flex min-h-hit items-center gap-2 rounded-pill ps-4 pe-1">
        <Icon name="check" size={20} className="text-ok" />
        <span className="text-sub font-semibold">{t("notify.on")}</span>
        <IconButton label={t("common.close")} icon="close" size={18} onClick={done} />
      </div>
    )
  if (answer === "failed")
    return (
      <Ask alert icon="bellOff" title={t("notify.failed")} text={t(phone ? "push.failedHere" : "notify.failedSub")}>
        <Button variant="main" busy={busy} onClick={turnOn}>
          {t("start.tryAgain")}
        </Button>
        <Button onClick={done}>{t("invite.notNow")}</Button>
      </Ask>
    )
  if (answer === "blocked")
    return (
      <>
        <Ask icon="bellOff" title={t("notify.off")} text={t("notify.offSub")}>
          {phone ? (
            <Button onClick={() => void One.openSettings()}>{t("push.openPhone")}</Button>
          ) : (
            <Button
              onClick={() => {
                setStill(false)
                setHow(true)
              }}
            >
              {t("notify.how")}
            </Button>
          )}
          <Button variant="ghost" onClick={done}>
            {t("notify.ok")}
          </Button>
        </Ask>
        <Sheet
          label={t("notify.howTitle")}
          title={t("notify.howTitle")}
          open={how}
          onCancel={() => setHow(false)}
          foot={
            <Button variant="main" wide busy={busy} onClick={turnOn}>
              {t("notify.check")}
            </Button>
          }
        >
          <div className="flex flex-col gap-4 px-4 pb-2">
            <p className="m-0 text-body text-ink-2">{t("notify.howSub")}</p>
            <Steps steps={[t("notify.how1"), t("notify.how2"), t("notify.how3")]} />
            {still ? (
              <p role="alert" className="m-0 text-sub font-medium text-danger">
                {t("notify.still")}
              </p>
            ) : null}
          </div>
        </Sheet>
      </>
    )
  return (
    <Ask icon="bell" title={t("notify.ask")} text={t("notify.askSub")}>
      <Button variant="main" busy={busy} onClick={turnOn}>
        {t("notify.turnOn")}
      </Button>
      <Button onClick={done}>{t("invite.notNow")}</Button>
    </Ask>
  )
}

export const FirstBar = ({ conversationId }: { conversationId: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const me: string | undefined = store.me?.person.id
  const fresh = useUi((u) => u.firstRun !== null && u.firstRun === me)
  const typing = useUi((u) => (u.drafts[conversationId] ?? "") !== "")
  const sending = useUi((u) => Object.values(u.pending).some((p) => p.conversationId === conversationId))
  const asked = useUi((u) => u.notifyAsked !== null && u.notifyAsked === me)
  const sent = useUi((u) => (u.sentCounts[conversationId] ?? 0) > 0)
  const askable = fresh || (phone && sent)
  // Asked of the server once per chat, and on the web only for someone new. Turning them on here must not take the answer away.
  const [able, setAble] = useState(false)
  useEffect(() => {
    // The browser may allow them because of the person before: this one is asked too.
    const on = pushState() === "on" && getUi().pushFor === me
    if (!askable || asked || on || pushState() === "none") return
    let live = true
    void canPush(session).then((yes) => live && setAble(yes))
    return () => {
      live = false
    }
  }, [session, askable, asked, me])
  // A Group nobody has written in says it all on its card (GroupStart): inviting people, or saying hello.
  if (!askable || me === undefined || newGroupOf(store, conversationId)) return null
  const group = groupOfConversation(store, conversationId)?.view
  const view = store.conversations[conversationId]
  const said =
    sending || (store.messages[conversationId] ?? []).some((m) => (m.authorId as string) === me && m.kind === "text")
  const step = firstStep({
    fresh,
    said,
    sent: phone && sent,
    typing,
    alone: group !== undefined && view?.members.people.length === 1 && can(group.myPermissions, "CreateInvites"),
    canAsk: able && !asked,
  })
  if (step === null) return null
  return (
    // Above the messages: on Android their list runs on under this bar, and would take its presses.
    <div className="relative z-10 mx-auto flex w-full max-w-column shrink-0 flex-col px-2 pb-2">
      {step === "hi" ? (
        <Button
          variant="main"
          className="mx-auto"
          onClick={() => {
            setDraft(conversationId, t(group ? "first.hiGroup" : "first.hiChat"))
            submitDraft(session, conversationId)
            focusComposer(conversationId)
          }}
        >
          {t("first.hi")}
        </Button>
      ) : step === "invite" ? (
        <Ask icon="userPlus" title={t("first.alone")} text={t("first.aloneSub")}>
          <Button variant="main" onClick={() => openSheet({ _tag: "AddMembers", groupId: group!.group.id })}>
            {t("first.invite")}
          </Button>
        </Ask>
      ) : (
        <Notify me={me} />
      )}
    </div>
  )
}
