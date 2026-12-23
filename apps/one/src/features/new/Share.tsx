// "Share as a template" (sheet `ShareBotTemplate`): what is shared and what never is, what the scan found, who sees it,
// then the link, a chat, a file or a folder for GitHub. A Bot shared before starts from what is shared now.
import {
  canShareDraft,
  changedSinceShared,
  editsFromShared,
  findingPlace,
  forwardTargets,
  loadTemplate,
  loadTemplateDraft,
  maybePrivateSkill,
  shareTemplate,
  templateDownload,
  templateErrors,
  templateFolder,
  templatePath,
  type TemplatePlace,
  templateWarnings,
  withDraftAutomation,
  withDraftSkill,
  zipFolder,
} from "@nawah/client"
import {
  type Bot,
  type BotTemplatePackage,
  type DraftSkill,
  MAX_PROMPT_LENGTH,
  type SharedTemplate,
  TEMPLATE_CATEGORIES,
  type TemplateDraft,
  type TemplateEdits,
  type TemplateFinding,
} from "@nawah/contracts"
import { One } from "one"
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react"
import { conversationHref, navigate } from "../../app/nav.ts"
import { getUi, openSheet, setDraft, type Sheet, type SharePage } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { AlertDialog, Button, cn, Icon, SearchField, Skeleton, Textarea, useToast } from "../../ui/index.ts"
import {
  focusRing,
  Heading,
  List,
  More,
  Note,
  Page,
  PageHead,
  PickRow,
  RadioRows,
  rowClass,
  SmallButton,
  SwitchRow,
  Words,
} from "../bot/settings/parts.tsx"
import { appOrigin } from "../group/origin.ts"
import { Field, NavRow, useAllGroups, usePageFocus, Window } from "./parts.tsx"
import { categoryWords, Findings, ReadPage } from "./Preview.tsx"
import { saveFile } from "./saveFile.ts"

type ShareSheet = Extract<Sheet, { _tag: "ShareBotTemplate" }>
type Audience = "link" | "server" | "public"

const LICENCES = ["MIT", "Apache-2.0", "CC-BY-4.0", "CC0-1.0"] as const

/** One page back; null on the first one, which goes to the Bot's settings. */
export const backInShare = (s: ShareSheet): Sheet =>
  s.page ? { _tag: "ShareBotTemplate", botId: s.botId } : { _tag: "BotSettings", botId: s.botId, tab: "general" }

/** What stops sharing, in words that say what to do. */
const Problem = ({ finding, go }: { finding: TemplateFinding; go: (place: TemplatePlace) => void }) => {
  const place = findingPlace(finding)
  const file =
    place?.part === "recipe" ? t(place.file === "soul" ? "share.part.soul" : "share.part.instructions") : finding.file
  return (
    <Note action={place ? <SmallButton onClick={() => go(place)}>{t("gal.goToIt")}</SmallButton> : undefined}>
      {finding.rule === "secret" && file !== null && finding.line !== null
        ? t("share.secret", { file: iso(file), line: finding.line })
        : finding.rule === "license"
          ? t("share.needsLicence")
          : finding.rule === "reserved-name"
            ? t("gal.rule.reserved-name")
            : [t("share.cant"), finding.message].join(" ")}
    </Note>
  )
}

const skillPlace = (skill: DraftSkill) =>
  t(
    skill.place === "bot"
      ? "share.skill.bot"
      : skill.place === "project"
        ? "share.skill.project"
        : skill.place === "computer"
          ? "share.skill.computer"
          : "share.skill.unknown",
  )

export const ShareTemplate = ({ s }: { s: ShareSheet }) => {
  const bot = useSessionState().store.bots.find((b) => b.bot.id === s.botId)?.bot
  return bot ? <Share key={bot.id} s={s} bot={bot} /> : null
}

const Share = ({ s, bot }: { s: ShareSheet; bot: Bot }) => {
  const session = useSession()
  const toast = useToast()
  const [draft, setDraftState] = useState<TemplateDraft | null>(null)
  /** What is shared now, to say what changed since. */
  const [before, setBefore] = useState<BotTemplatePackage | null>(null)
  const [edits, setEdits] = useState<TemplateEdits>({})
  const [audience, setAudience] = useState<Audience>("link")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  /** Goes up with each draft asked for: a late answer to an older one is dropped. */
  const asked = useRef(0)
  const page = s.page
  const place = page ? (page._tag === "chat" ? "chat" : `read ${page.place.part} ${page.place.file}`) : "share"
  const titleRef = usePageFocus(place)

  const load = async (next: TemplateEdits, who: Audience): Promise<TemplateDraft | null> => {
    const mine = ++asked.current
    setError(null)
    try {
      const got = await session.run((call) => loadTemplateDraft(call, bot.id, next, who === "public"))
      if (asked.current !== mine) return null
      setDraftState(got)
      return got
    } catch (e) {
      if (asked.current === mine) setError((e as Error).message)
      return null
    }
  }
  const start = async () => {
    const first = await load({}, "link")
    const shared = first?.shared
    if (!first || !shared) return
    const known = await session.run((call) => loadTemplate(call, { _tag: "server", id: shared.id })).catch(() => null)
    if (!known) return
    const mine = editsFromShared(known.package, first)
    const who = shared.listed ? "server" : "link"
    setBefore(known.package)
    setEdits(mine)
    setAudience(who)
    await load(mine, who)
  }
  useEffect(() => void start(), [])

  const change = (next: TemplateEdits, who = audience) => {
    setEdits(next)
    setAudience(who)
    void load(next, who)
  }
  const shared = draft?.shared ?? null
  const ready = draft !== null && canShareDraft(draft)
  const same = shared !== null && draft?.digest === shared.digest && shared.listed === (audience === "server")
  const url = shared ? `${appOrigin()}${templatePath(shared.id)}` : null

  const publish = async () => {
    setBusy(true)
    // The draft on screen may be a moment behind what was just typed or picked.
    const now = await load(edits, audience)
    if (now?.package && now.digest !== null && canShareDraft(now)) {
      try {
        const result: SharedTemplate = await session.run((call) =>
          shareTemplate(call, bot.id, { ...now, digest: now.digest! }, edits, audience === "server"),
        )
        setBefore(now.package)
        setDraftState({ ...now, shared: result })
        toast(t(shared ? "share.updated" : "share.created"))
      } catch (e) {
        const message = (e as Error).message
        await load(edits, audience)
        setError(message)
      }
    }
    setBusy(false)
  }
  const stop = () => {
    if (!shared) return
    session.call("templates.unpublish", { id: shared.id }).then(
      () => {
        setBefore(null)
        toast(t("share.stopped"))
        void load(edits, audience)
      },
      (e: Error) => toast(e.message),
    )
  }
  const save = (file: Promise<void>) => void file.catch(() => toast(t("share.saveFailed")))
  const downloadFile = () => {
    if (!draft?.package) return
    const { name, text } = templateDownload(draft.package)
    save(saveFile(name, text, "application/json"))
  }
  const downloadFolder = () => {
    if (!draft?.package) return
    const { name, files } = templateFolder(draft.package)
    save(saveFile(`${name}.zip`, zipFolder(name, files), "application/zip"))
  }
  const copy = () =>
    url &&
    One.Clipboard.setString(url).then(
      (ok) => toast(ok === false ? t("copyFailed") : t("common.copied")),
      () => toast(t("copyFailed")),
    )
  const go = (next: SharePage) => openSheet({ ...s, page: next })
  const read = (at: TemplatePlace) => go({ _tag: "read", place: at })

  const body = (): ReactNode => {
    if (page?._tag === "chat") return <ChatPage url={url} titleRef={titleRef} />
    if (page?._tag === "read" && draft?.package) {
      const recipe = page.place.part === "recipe"
      return (
        <ReadPage
          pkg={draft.package}
          place={page.place}
          titleRef={titleRef}
          footer={
            recipe ? (
              <Button
                variant="primary"
                className="max-md:h-11"
                onClick={() => openSheet({ _tag: "BotSettings", botId: bot.id, tab: "instructions" })}
              >
                <Icon name="edit" size={15} />
                {t("share.editRecipe")}
              </Button>
            ) : undefined
          }
        />
      )
    }
    if (draft === null)
      return (
        <Page>
          <PageHead titleRef={titleRef} title={title} lead={t("share.lead")} />
          {error ? (
            <Note action={<SmallButton onClick={() => void start()}>{t("bs.retry")}</SmallButton>}>
              {t("bs.loadFailed")} <span dir="auto">{error}</span>
            </Note>
          ) : (
            <div role="status" aria-label={t("common.loading")} className="flex flex-col gap-3">
              <Skeleton className="h-40 rounded-xl" />
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-32 rounded-xl" />
            </div>
          )}
        </Page>
      )
    const errors = templateErrors(draft.findings)
    const warnings = templateWarnings(draft.findings)
    const near = draft.skills.filter((x) => !maybePrivateSkill(x))
    const far = draft.skills.filter(maybePrivateSkill)
    const since = before && draft.package ? changedSinceShared(before, draft.package) : null
    const skillRow = (x: DraftSkill) => (
      <li key={x.name} data-skill={x.name}>
        <SwitchRow
          title={x.name}
          sub={[
            x.problem ?? skillPlace(x),
            ...(x.leftOut.length > 0 ? [t("share.leftOut", { files: x.leftOut.map(iso).join(", ") })] : []),
          ].join(". ")}
          on={x.included}
          disabled={x.problem !== null}
          set={(on) => change(withDraftSkill(edits, x.name, on))}
        />
      </li>
    )
    return (
      <Page
        footer={
          <>
            {audience === "public" ? (
              <Button
                variant="primary"
                className="max-md:h-11 max-md:flex-1"
                disabled={!ready}
                onClick={downloadFolder}
              >
                <Icon name="download" size={15} />
                {t("share.folder")}
              </Button>
            ) : (
              <Button
                variant="primary"
                className="max-md:h-11 max-md:flex-1"
                disabled={!ready || busy || same}
                onClick={() => void publish()}
              >
                {t(
                  same
                    ? "share.upToDate"
                    : shared
                      ? "share.update"
                      : audience === "server"
                        ? "share.onServer"
                        : "share.link",
                )}
              </Button>
            )}
            <Button className="max-md:h-11" disabled={!ready} onClick={downloadFile}>
              {t("share.file")}
            </Button>
          </>
        }
      >
        <PageHead titleRef={titleRef} title={title} lead={t("share.lead")} />
        {error ? (
          <div role="alert" className="mb-3">
            <Note>
              <span dir="auto">{error}</span>
            </Note>
          </div>
        ) : null}
        {shared && url ? (
          <section
            aria-label={t("share.now")}
            className="mb-1 flex flex-col gap-3 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] p-3.5"
          >
            <div className="flex flex-col">
              <h4 className="text-sm font-semibold">
                {t(shared.delisted ? "share.delisted" : shared.listed ? "share.nowServer" : "share.nowLink")}
              </h4>
              <p className="text-[12.5px] text-[var(--ink-2)]" aria-live="polite">
                {since && since.fields.length + since.skills.length > 0
                  ? t("share.since", {
                      parts: [
                        ...since.fields.map((f) => t(`share.part.${f as "soul"}`)),
                        ...since.skills.map((name) => iso(name)),
                      ].join(t("share.comma")),
                    })
                  : t("share.sinceNothing")}
              </p>
            </div>
            <code
              dir="ltr"
              data-share-url=""
              className="overflow-x-auto rounded-md bg-[var(--bg)] px-2.5 py-2 text-start font-mono text-xs whitespace-nowrap select-text"
            >
              {url}
            </code>
            <div className="flex flex-wrap gap-2">
              <SmallButton onClick={() => void copy()}>{t("share.copy")}</SmallButton>
              <SmallButton onClick={() => go({ _tag: "chat" })}>{t("share.toChat")}</SmallButton>
              <Button
                variant="danger"
                className="ms-auto h-8 px-3 text-[13px] max-md:h-11"
                onClick={() => setAsking(true)}
              >
                {t("share.stop")}
              </Button>
            </div>
          </section>
        ) : null}

        <div className={cn(!shared && "[&>div]:mt-0")}>
          <Heading>{t("share.shared")}</Heading>
        </div>
        <List label={t("share.shared")}>
          <li>
            {draft.package ? (
              <NavRow
                title={t("share.always")}
                sub={t("gal.readAll")}
                end={<span className="shrink-0 text-[13px] text-[var(--ink-2)]">{t("share.alwaysOn")}</span>}
                onClick={() => read({ part: "recipe", file: null, line: null })}
              />
            ) : (
              <div className={rowClass}>
                <Words title={t("share.always")} />
                <span className="shrink-0 text-[13px] text-[var(--ink-2)]">{t("share.alwaysOn")}</span>
              </div>
            )}
          </li>
          {near.map(skillRow)}
          {draft.automations.map((a) => (
            <li key={a.id} data-automation={a.name}>
              <SwitchRow
                title={t("share.automation", { name: iso(a.name) })}
                sub={t(
                  a.problem === "place"
                    ? "share.automationPlace"
                    : a.problem === "past"
                      ? "share.automationPast"
                      : "share.automationHint",
                )}
                on={a.included}
                disabled={a.problem !== null}
                set={(on) => change(withDraftAutomation(edits, draft, a.id, on))}
              />
            </li>
          ))}
        </List>
        {far.length > 0 ? (
          <More title={t("share.computerSkills", { count: far.length })} open={far.some((x) => x.included)}>
            <Note>{t("share.computerSkillsHint")}</Note>
            <List>{far.map(skillRow)}</List>
          </More>
        ) : null}
        {draft.computer !== "ready" ? (
          <p className="mt-2 text-[12.5px] text-[var(--muted)]">
            {t(draft.computer === "offline" ? "share.offline" : "share.outdated")}
          </p>
        ) : null}

        <Heading>{t("share.never")}</Heading>
        <p className="text-[13px] text-[var(--muted)]">{t("share.neverHint")}</p>
        {errors.length > 0 ? (
          <div data-share-errors="" aria-live="polite" className="mt-3 flex flex-col gap-2">
            {errors.map((f, i) => (
              <Problem key={i} finding={f} go={read} />
            ))}
          </div>
        ) : null}
        {warnings.length > 0 ? (
          <>
            <Heading hint={t("share.warningsHint")}>{t("gal.findings")}</Heading>
            <Findings findings={warnings} go={read} />
          </>
        ) : null}

        <Heading>{t("share.who")}</Heading>
        <RadioRows
          label={t("share.who")}
          value={audience}
          options={[
            { value: "link", title: t("share.who.link"), sub: t("share.who.linkHint") },
            { value: "server", title: t("share.who.server"), sub: t("share.who.serverHint") },
            { value: "public", title: t("share.who.public"), sub: t("share.who.publicHint") },
          ]}
          pick={(who) => change(edits, who)}
        />
        {audience === "public" ? (
          <ol className="mt-3 flex list-decimal flex-col gap-1.5 ps-5 text-[13px]">
            <li>{t("share.github1")}</li>
            <li>
              {t("share.github2")}{" "}
              <code dir="ltr" className="rounded bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-xs select-text">
                nawah-bot
              </code>
            </li>
            <li>{t("share.github3")}</li>
          </ol>
        ) : null}

        <Heading>{t("share.about")}</Heading>
        <About
          key={before ? "shared" : "new"}
          edits={edits}
          description={edits.description ?? draft.package?.description ?? ""}
          category={edits.category ?? draft.package?.category ?? "assistant"}
          change={change}
        />
        <AlertDialog
          open={asking}
          onOpenChange={setAsking}
          title={t("share.stopAsk")}
          description={t("share.stopSure")}
          confirmLabel={t("share.stop")}
          cancelLabel={t("common.cancel")}
          danger
          onConfirm={stop}
        />
      </Page>
    )
  }
  const title = t("share.title", { name: iso(bot.displayName) })
  return (
    <Window
      title={title}
      back={() => openSheet(backInShare(s))}
      backLabel={page ? t("share.back") : t("bs.general")}
      place={place}
    >
      {body()}
    </Window>
  )
}

/** Its description, category, licence and first task. Text goes out when its field is left. */
const About = ({
  edits,
  description: saved,
  category,
  change,
}: {
  edits: TemplateEdits
  description: string
  category: string
  change: (edits: TemplateEdits) => void
}) => {
  const [description, setDescription] = useState(saved)
  const [task, setTask] = useState(edits.firstTask ?? "")
  const without = (key: keyof TemplateEdits): TemplateEdits => {
    const { [key]: _, ...rest } = edits
    return rest
  }
  return (
    <div className="flex flex-col gap-4">
      <Field label={t("share.description")} hint={t("share.descriptionHint")}>
        <Textarea
          rows={2}
          dir="auto"
          maxLength={300}
          className="max-md:text-[16px]"
          value={description}
          onChange={(e) => setDescription(e.currentTarget.value)}
          onBlur={() => {
            const words = description.trim()
            if (words !== saved) change(words === "" ? without("description") : { ...edits, description: words })
          }}
        />
      </Field>
      <List>
        <li>
          <PickRow
            title={t("gal.category")}
            value={category}
            options={[
              ...TEMPLATE_CATEGORIES.map((c) => ({ value: c as string, label: categoryWords(c) })),
              ...((TEMPLATE_CATEGORIES as ReadonlyArray<string>).includes(category)
                ? []
                : [{ value: category, label: category }]),
            ]}
            pick={(next) => change({ ...edits, category: next })}
          />
        </li>
        <li>
          <PickRow
            title={t("share.licence")}
            sub={t("share.licenceHint")}
            value={edits.license ?? ""}
            options={[
              { value: "", label: t("share.licenceNone") },
              ...[...new Set<string>([...LICENCES, ...(edits.license ? [edits.license] : [])])].map((l) => ({
                value: l,
                label: l,
              })),
            ]}
            // The text that came with another licence doesn't go with this one.
            pick={(l) => change({ ...edits, license: l === "" ? null : l, licenseText: null })}
          />
        </li>
      </List>
      <Field label={t("gal.firstTask")} hint={t("share.firstTaskHint")}>
        <Textarea
          rows={2}
          dir="auto"
          maxLength={MAX_PROMPT_LENGTH}
          className="max-md:text-[16px]"
          value={task}
          onChange={(e) => setTask(e.currentTarget.value)}
          onBlur={() => {
            const words = task.trim()
            if (words !== (edits.firstTask ?? "")) change({ ...edits, firstTask: words === "" ? null : words })
          }}
        />
      </Field>
    </div>
  )
}

/** Pick a chat: the link goes in its composer, and is sent only when they send it. */
const ChatPage = ({ url, titleRef }: { url: string | null; titleRef: Ref<HTMLHeadingElement> }) => {
  const { store } = useSessionState()
  const [query, setQuery] = useState("")
  useAllGroups()
  const targets = forwardTargets(store, query)
  const pick = (id: string) => {
    const text = getUi().drafts[id]?.trimEnd()
    if (url) setDraft(id, text ? `${text} ${url}` : url)
    openSheet(null)
    void navigate(conversationHref(id))
  }
  return (
    <Page>
      <PageHead titleRef={titleRef} title={t("share.toChat")} lead={t("share.toChatLead")} />
      <SearchField label={t("select.search")} value={query} onChange={setQuery} className="mb-3 h-10 max-md:h-11" />
      {targets.length === 0 ? (
        <p role="status" className="py-6 text-center text-sm text-[var(--muted)]">
          {t("select.none")}
        </p>
      ) : (
        <List label={t("share.toChat")}>
          {targets.map((x) => (
            <li key={x.conversationId}>
              <button
                type="button"
                data-share-to={x.conversationId}
                className={cn(rowClass, focusRing, "transition-colors hover:bg-[var(--hover)]")}
                onClick={() => pick(x.conversationId)}
              >
                <Words title={x.title} sub={x.sub} auto />
              </button>
            </li>
          ))}
        </List>
      )}
    </Page>
  )
}
