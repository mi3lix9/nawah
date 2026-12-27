// "Share as a template" (sheet `ShareBotTemplate`): what is shared and what never is, what the scan found, who sees it,
// then the link, a chat, a file or a folder for GitHub. A Bot shared before starts from what is shared now.
import { ringInside } from "../../ui/press.ts"
import {
  canShareDraft,
  changedSinceShared,
  editsFromShared,
  findingPlace,
  forwardTargets,
  loadTemplate,
  maybePrivateSkill,
  templateDownload,
  templateErrors,
  templateFolder,
  templatePath,
  type TemplatePlace,
  templateWarnings,
  withDraftAutomation,
  withDraftSkill,
  zipFolder,
  anyChanged,
  type ChangedParts,
  draftFor,
  isDraftOf,
  loadShownDraft,
  NO_CHANGES,
  type ShownDraft,
  shareShown,
} from "@nawah/client"
import {
  type Bot,
  type BotTemplatePackage,
  type DraftSkill,
  MAX_PROMPT_LENGTH,
  TEMPLATE_CATEGORIES,
  type TemplateEdits,
  type TemplateFinding,
} from "@nawah/contracts"
import { One } from "one"
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react"
import { conversationHref, navigate } from "../../app/nav.ts"
import { getUi, openSheet, setDraft, type Sheet, type SharePage } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { AlertDialog, Button, cn, Icon, SearchPill, Skeleton, useToast } from "../../ui/index.ts"
import {
  Heading,
  LinkRow,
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
  TextArea,
  Words,
} from "../bot/settings/parts.tsx"
import { appOrigin } from "../group/origin.ts"
import { useAllGroups, usePageFocus, Window } from "./parts.tsx"
import { categoryWords, Findings, ReadPage } from "./Preview.tsx"
import { saveFile } from "./saveFile.ts"

type ShareSheet = Extract<Sheet, { _tag: "ShareBotTemplate" }>
type Audience = "link" | "server" | "public"

const LICENCES = ["MIT", "Apache-2.0", "CC-BY-4.0", "CC0-1.0"] as const

/** One page back; null on the first one, which goes to the Bot's settings. */
export const backInShare = (s: ShareSheet): Sheet =>
  s.page ? { _tag: "ShareBotTemplate", botId: s.botId } : { _tag: "BotSettings", botId: s.botId, tab: "general" }

/** What stops sharing, in words that say what to do. */
const Problem = ({ finding, go, bot }: { finding: TemplateFinding; go: (place: TemplatePlace) => void; bot: Bot }) => {
  // It has no instructions: nothing to read there, only somewhere to write them.
  if (
    finding.rule === "field" &&
    finding.field === "instructions" &&
    bot.soul.trim() === "" &&
    bot.instructions.trim() === ""
  )
    return (
      <Note
        action={
          <SmallButton onClick={() => openSheet({ _tag: "BotSettings", botId: bot.id, tab: "instructions" })}>
            {t("share.openInstructions")}
          </SmallButton>
        }
      >
        <b className="block font-semibold">{t("share.noInstructions", { name: iso(bot.displayName) })}</b>
        {t("share.noInstructionsDo")}
      </Note>
    )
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

const partWords = ({ fields, skills }: ChangedParts) =>
  [...fields.map((f) => t(`share.part.${f as "soul"}`)), ...skills.map(iso)].join(t("bs.comma"))

/** Where to read what changed first. */
const movedPlace = ({ fields, skills }: ChangedParts): TemplatePlace =>
  skills[0] !== undefined
    ? { part: "skill", file: skills[0], line: null }
    : { part: fields.includes("automations") ? "automations" : "recipe", file: null, line: null }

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
  /** The draft on screen. The edits go ahead of it while someone types, or until a new one arrives. */
  const [shown, setShown] = useState<ShownDraft | null>(null)
  const draft = shown?.draft ?? null
  /** What is shared now, to say what changed since. */
  const [before, setBefore] = useState<BotTemplatePackage | null>(null)
  const [edits, setEdits] = useState<TemplateEdits>({})
  /** What another device changed in the Bot since it was first shown here. */
  const [moved, setMoved] = useState<ChangedParts>(NO_CHANGES)
  const [audience, setAudience] = useState<Audience>("link")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  /** What a press stopped at: brought into view, wherever the page was. */
  const stopped = useRef<HTMLDivElement | null>(null)
  const [stops, setStops] = useState(0)
  useEffect(() => {
    if (stops > 0) void stopped.current?.scrollIntoView?.({ block: "center" })
  }, [stops])
  /** Goes up with each draft asked for: a late answer to an older one is dropped. */
  const asked = useRef(0)
  const page = s.page
  const place = page ? (page._tag === "chat" ? "chat" : `read ${page.place.part} ${page.place.file}`) : "share"
  const titleRef = usePageFocus(place)

  const load = async (next: TemplateEdits, who: Audience) => {
    if (!shown) return
    const mine = ++asked.current
    setError(null)
    try {
      const got = await session.run((call) => draftFor(call, bot.id, shown, next, who === "public"))
      if (asked.current !== mine) return
      setShown(got.shown)
      if (anyChanged(got.moved)) setMoved(got.moved)
    } catch (e) {
      if (asked.current === mine) setError((e as Error).message)
    }
  }
  const start = async () => {
    setError(null)
    try {
      const first = await session.run((call) => loadShownDraft(call, bot.id, {}, false))
      const { shared } = first.draft
      const known =
        shared && (await session.run((call) => loadTemplate(call, { _tag: "server", id: shared.id })).catch(() => null))
      if (!known) return setShown(first)
      const mine = editsFromShared(known.package, first.draft)
      const again = await session.run((call) => loadShownDraft(call, bot.id, mine, false))
      setBefore(known.package)
      setEdits(mine)
      setAudience(shared.listed ? "server" : "link")
      setShown(again)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  useEffect(() => void start(), [])

  const change = (next: TemplateEdits, who = audience) => {
    setEdits(next)
    setAudience(who)
    void load(next, who)
  }
  const shared = draft?.shared ?? null
  const listed = audience === "server"
  /** The draft on screen is the one of what is typed and picked. */
  const current = shown !== null && isDraftOf(shown, edits, audience === "public")
  const ready = draft !== null && (!current || canShareDraft(draft))
  const same = current && shared !== null && draft?.digest === shared.digest && shared.listed === listed
  const url = shared ? `${appOrigin()}${templatePath(shared.id)}` : null

  /** One action at a time, on the draft of what is typed and picked now. */
  const act = async (run: (shown: ShownDraft) => Promise<void>) => {
    if (!shown || busy) return
    setBusy(true)
    setError(null)
    setMoved(NO_CHANGES)
    // An earlier draft still on its way mustn't replace this one.
    asked.current++
    try {
      await run(shown)
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  const publish = () =>
    act(async (from) => {
      const result = await session.run((call) => shareShown(call, bot.id, from, edits, listed))
      setShown(result.shown)
      setMoved(result.moved)
      if (!result.shared) return setStops((n) => n + 1)
      setBefore(result.shown.draft.package)
      toast(t(shared ? "share.updated" : "share.created"))
    })
  /** A file of exactly this draft; not while something in it has to be looked at first. */
  const download = (write: (pkg: BotTemplatePackage) => Promise<void>) =>
    act(async (from) => {
      const now = await session.run((call) => draftFor(call, bot.id, from, edits, audience === "public"))
      setShown(now.shown)
      setMoved(now.moved)
      const { package: pkg } = now.shown.draft
      if (anyChanged(now.moved) || pkg === null || !canShareDraft(now.shown.draft)) return setStops((n) => n + 1)
      await write(pkg).catch(() => toast(t("share.saveFailed")))
    })
  const downloadFile = () =>
    download((pkg) => {
      const { name, text } = templateDownload(pkg)
      return saveFile(name, text, "application/json")
    })
  const downloadFolder = () =>
    download((pkg) => {
      const { name, files } = templateFolder(pkg)
      return saveFile(`${name}.zip`, zipFolder(name, files), "application/zip")
    })
  const stop = () => {
    if (!shared) return
    session.call("templates.unpublish", { id: shared.id }).then(
      () => {
        setBefore(null)
        setShown((x) => x && { ...x, draft: { ...x.draft, shared: null } })
        toast(t("share.stopped"))
      },
      (e: Error) => toast(e.message),
    )
  }
  const copy = () =>
    url &&
    One.Clipboard.setString(url).then(
      (ok) => toast(ok === false ? t("copyFailed") : t("common.copied")),
      () => toast(t("copyFailed")),
    )
  const go = (next: SharePage) => {
    // What is read is the draft of what is typed.
    if (!current) void load(edits, audience)
    openSheet({ ...s, page: next })
  }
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
                variant="main"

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
              <Skeleton className="h-40 rounded-card" />
              <Skeleton className="h-24 rounded-card" />
              <Skeleton className="h-32 rounded-card" />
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
          title={t("share.skillNamed", { name: iso(x.name) })}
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
                variant="main"

                disabled={!ready || busy}
                onClick={() => void downloadFolder()}
              >
                <Icon name="download" size={15} />
                {t("share.folder")}
              </Button>
            ) : (
              <Button
                variant="main"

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
          </>
        }
      >
        <PageHead titleRef={titleRef} title={title} lead={t("share.lead")} />
        {anyChanged(moved) ? (
          <div ref={stopped} role="alert" data-moved="" className="mb-3">
            <Note action={<SmallButton onClick={() => read(movedPlace(moved))}>{t("share.readIt")}</SmallButton>}>
              {t("share.moved", { parts: partWords(moved) })}
            </Note>
          </div>
        ) : null}
        {error ? (
          <div role="alert" className="mb-3">
            <Note>
              <span dir="auto">{error}</span>
            </Note>
          </div>
        ) : null}
        {errors.length > 0 ? (
          <div
            ref={anyChanged(moved) ? undefined : stopped}
            data-share-errors=""
            aria-live="polite"
            className="mb-3 flex flex-col gap-2"
          >
            {errors.map((f, i) => (
              <Problem key={i} finding={f} go={read} bot={bot} />
            ))}
          </div>
        ) : null}
        {shared && url ? (
          <section
            aria-label={t("share.now")}
            className="mb-1 flex flex-col gap-3 rounded-card border border-accent bg-accent-soft p-3.5"
          >
            <div className="flex flex-col">
              <h4 className="text-sub font-semibold">
                {t(shared.delisted ? "share.delisted" : shared.listed ? "share.nowServer" : "share.nowLink")}
              </h4>
              <p className="text-meta text-ink-2" aria-live="polite">
                {since && anyChanged(since) ? t("share.since", { parts: partWords(since) }) : t("share.sinceNothing")}
              </p>
            </div>
            <code
              dir="ltr"
              data-share-url=""
              // A narrow window scrolls it: with the arrow keys too.
              tabIndex={0}
              className={cn(
                "rounded-control bg-bg px-2.5 py-2 text-start font-mono text-meta select-text",
                // The apps don't draw what a text scrolls to.
                process.env.ONE_PLATFORM === "web" ? "overflow-x-auto whitespace-nowrap" : "break-all",
              )}
            >
              {url}
            </code>
            <div className="flex flex-wrap gap-2">
              <SmallButton onClick={() => void copy()}>{t("share.copy")}</SmallButton>
              <SmallButton onClick={() => go({ _tag: "chat" })}>{t("share.toChat")}</SmallButton>
              <Button variant="danger" className="ms-auto" onClick={() => setAsking(true)}>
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
              <LinkRow
                icon="file"
                title={t("share.always")}
                sub={t("gal.readAll")}
                tag={t("share.alwaysOn")}
                onClick={() => read({ part: "recipe", file: null, line: null })}
              />
            ) : (
              <div className={rowClass}>
                <Words title={t("share.always")} />
                <span className="shrink-0 text-meta text-ink-2">{t("share.alwaysOn")}</span>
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
          <p className="mt-2 text-meta text-muted">
            {t(draft.computer === "offline" ? "share.offline" : "share.outdated")}
          </p>
        ) : null}

        <div className="mt-3">
          <Note tone="info" icon="lock">
            <b className="block font-semibold">{t("share.never")}</b>
            {t("share.neverHint")}
          </Note>
        </div>
        {warnings.length > 0 ? (
          <>
            <Heading hint={t("share.warningsHint")}>{t("gal.findings")}</Heading>
            <Findings findings={warnings} go={read} />
          </>
        ) : null}

        <Heading>{t("share.description")}</Heading>
        <Description
          key={before ? "shared" : "new"}
          edits={edits}
          saved={edits.description ?? draft.package?.description ?? ""}
          type={setEdits}
          leave={() => void load(edits, audience)}
        />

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
          <ol className="mt-3 flex list-decimal flex-col gap-1.5 ps-5 text-meta">
            <li>{t("share.github1")}</li>
            <li>
              {t("share.github2")}{" "}
              <code dir="ltr" className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-meta select-text">
                nawah-bot
              </code>
            </li>
            <li>{t("share.github3")}</li>
          </ol>
        ) : null}

        <More title={t("share.more")}>
          <About
            key={before ? "shared" : "new"}
            edits={edits}
            category={edits.category ?? draft.package?.category ?? "assistant"}
            type={setEdits}
            leave={() => void load(edits, audience)}
            change={change}
          />
          <Button wide disabled={!ready || busy} onClick={() => void downloadFile()}>
            <Icon name="download" size={20} />
            {t("share.file")}
          </Button>
        </More>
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
    <Window title={t("share.back")} back={() => openSheet(backInShare(s))} place={place}>
      {body()}
    </Window>
  )
}

/** One line on what it does. It is an edit as it is typed; its draft comes when it is left. */
const Description = ({
  edits,
  saved,
  type,
  leave,
}: {
  edits: TemplateEdits
  saved: string
  type: (edits: TemplateEdits) => void
  leave: () => void
}) => {
  const [text, setText] = useState(saved)
  return (
    <TextArea
      label={t("share.description")}
      hideLabel
      rows={2}
      max={300}
      value={text}
      onChange={(next) => {
        setText(next)
        const { description: _, ...rest } = edits
        // Without one, it is the Bot's own again.
        type(next.trim() === "" ? rest : { ...rest, description: next.trim() })
      }}
      onBlur={leave}
    />
  )
}

/** Its category, licence and first task. */
const About = ({
  edits,
  category,
  type,
  leave,
  change,
}: {
  edits: TemplateEdits
  category: string
  type: (edits: TemplateEdits) => void
  leave: () => void
  change: (edits: TemplateEdits) => void
}) => {
  const [task, setTask] = useState(edits.firstTask ?? "")
  return (
    <div className="flex flex-col gap-4">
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
      <TextArea
        label={t("gal.firstTask")}
        hint={t("share.firstTaskHint")}
        rows={2}
        max={MAX_PROMPT_LENGTH}
        value={task}
        onChange={(text) => {
          setTask(text)
          type({ ...edits, firstTask: text.trim() || null })
        }}
        onBlur={leave}
      />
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
      <SearchPill label={t("select.search")} value={query} onChange={setQuery} className="mb-3" />
      {targets.length === 0 ? (
        <p role="status" className="py-6 text-center text-sub text-muted">
          {t("select.none")}
        </p>
      ) : (
        <List label={t("share.toChat")}>
          {targets.map((x) => (
            <li key={x.conversationId}>
              <button
                type="button"
                data-share-to={x.conversationId}
                className={cn(rowClass, ringInside, "")}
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
