// The question before a Bot gets what I write: who runs it, on whose computer, which AI company gets the text, and what it
// reads. For one Bot, or once for all the Bots of a Group.
import { companyWords, type ConsentAsk } from "@nawah/client"
import type { Bot } from "@nawah/contracts"
import { useState } from "react"
import { setUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Button, Icon, IconButton, type IconName, Row, RowGroup, Sheet } from "../../ui/index.ts"
import { openUrl } from "../conversation/message/open" // no extension: the platform file wins
import { useOffline } from "../settings/pieces.tsx"
import { BotAvatar } from "../shell/avatars.tsx"
import { answer } from "./ask.ts"

const Fact = ({ icon, children }: { icon: IconName; children: string }) => (
  <li className="flex items-start gap-3 text-body leading-snug">
    <Icon name={icon} size={22} className="mt-0.5 text-ink-2" />
    <span className="min-w-0 flex-1 wrap-anywhere">{children}</span>
  </li>
)

/** Its own privacy policy and website, or the sentence that stands in for a policy. */
export const BotLinks = ({ bot }: { bot: Pick<Bot, "privacyUrl" | "websiteUrl"> }) => (
  <>
    {bot.privacyUrl || bot.websiteUrl ? (
      <RowGroup className="bg-field">
        {(["privacyUrl", "websiteUrl"] as const).map((key) => {
          const url = bot[key]
          return url ? (
            <Row
              key={key}
              icon={key === "privacyUrl" ? "shield" : "globe"}
              label={t(key === "privacyUrl" ? "consent.policy" : "consent.website")}
              sub={<bdi dir="ltr">{url.replace(/^https:\/\//, "").replace(/\/$/, "")}</bdi>}
              onClick={() => void openUrl(url)}
            />
          ) : null
        })}
      </RowGroup>
    ) : null}
    {bot.privacyUrl ? null : <p className="m-0 px-1 text-meta text-muted">{t("consent.noPolicy")}</p>}
  </>
)

const One = ({ bot, ask }: { bot: Bot; ask: ConsentAsk }) => (
  <>
    <div className="flex items-center gap-3">
      <BotAvatar bot={bot} size={52} />
      <div className="min-w-0">
        <p dir="auto" className="m-0 text-name font-semibold wrap-anywhere">
          {bot.displayName}
        </p>
        <span className="text-sub text-muted">{iso(`@${bot.handle}`)}</span>
      </div>
    </div>
    {ask.changed ? <p className="m-0 text-sub text-ink-2">{t("consent.changed")}</p> : null}
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      <Fact icon="laptop">{t("consent.runs", { owner: iso(bot.ownerName) })}</Fact>
      <Fact icon="send">{t("consent.sends", { company: companyWords(bot.aiCompany, bot.ownerName) })}</Fact>
      <Fact icon="eye">{t(ask.guest ? "consent.readsGuest" : "consent.reads")}</Fact>
    </ul>
    <BotLinks bot={bot} />
  </>
)

const Several = ({ bots }: { bots: ReadonlyArray<Bot> }) => (
  <>
    <RowGroup label={t("consent.bots")} className="bg-field">
      {bots.map((bot) => (
        <Row
          key={bot.id}
          lead={<BotAvatar bot={bot} size={40} />}
          label={<bdi>{bot.displayName}</bdi>}
          sub={t("consent.sendsShort", {
            owner: iso(bot.ownerName),
            company: companyWords(bot.aiCompany, bot.ownerName),
          })}
          {...(bot.privacyUrl ? { end: <Policy bot={bot} url={bot.privacyUrl} /> } : {})}
        />
      ))}
    </RowGroup>
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      <Fact icon="eye">{t("consent.readsGroup")}</Fact>
    </ul>
    {bots.every((b) => b.privacyUrl) ? null : <p className="m-0 px-1 text-meta text-muted">{t("consent.noPolicy")}</p>}
  </>
)

const Policy = ({ bot, url }: { bot: Bot; url: string }) => (
  <IconButton icon="shield" label={`${t("consent.policy")}: ${bot.displayName}`} onClick={() => void openUrl(url)} />
)

export const ConsentSheet = ({ ask, open }: { ask: ConsentAsk; open: boolean }) => {
  const session = useSession()
  const offline = useOffline()
  const [busy, setBusy] = useState<"yes" | "no" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const group = ask.target._tag === "group"
  const bot = ask.bots[0]
  const choose = (allow: boolean) => {
    setBusy(allow ? "yes" : "no")
    setError(null)
    answer(session, ask, allow)
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(null))
  }
  const title = group
    ? t("consent.titleGroup", { count: ask.bots.length })
    : t("consent.title", { bot: iso(bot?.displayName ?? "") })
  return (
    <Sheet
      open={open}
      onCancel={() => setUi({ consent: null })}
      label={title}
      title={title}
      className="md:max-w-110"
      foot={
        <>
          {error ? (
            <p role="alert" dir="auto" className="m-0 px-1 text-sub text-danger">
              {error}
            </p>
          ) : null}
          <Button variant="main" wide busy={busy === "yes"} disabled={offline} onClick={() => choose(true)}>
            {t("consent.allow")}
          </Button>
          <Button wide busy={busy === "no"} disabled={offline} onClick={() => choose(false)}>
            {t("consent.notNow")}
          </Button>
        </>
      }
    >
      <div data-consent={ask.target._tag} className="flex flex-col gap-4 px-4 pt-1 pb-2">
        {group ? <Several bots={ask.bots} /> : bot ? <One bot={bot} ask={ask} /> : null}
        <p className="m-0 text-meta text-muted">
          {t(group ? "consent.no" : "consent.noBot")} {t("consent.later")} {t("consent.sent")}
        </p>
      </div>
    </Sheet>
  )
}
