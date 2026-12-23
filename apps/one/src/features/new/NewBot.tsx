// New Bot (sheet `NewBot`): who it is for, what it starts from, then the computer it works on. The gallery of
// templates and a template's preview are pages of the same window, so a choice made on one page stays on the next.
import {
  canUseTemplate,
  cappedMode,
  createBot,
  EMPTY_NEW_BOT,
  firstRoomOf,
  homeGroupChoices,
  loadTemplate,
  modeThatRuns,
  modelKey,
  type NewBotForm,
  newBotGap,
  botHandleInput,
  offeredModes,
  onlyChoice,
  placesOn,
  templateChangedTo,
  templateKey,
  type TemplatePlace,
} from "@nawah/client"
import type { Connector, TemplatePreview, TemplateRef } from "@nawah/contracts"
import { type Ref, useEffect, useRef, useState } from "react"
import { conversationHref, goHome, navigate, roomHref } from "../../app/nav.ts"
import { getUi, type NewBotPage, openSheet, type Sheet, setDraft, setUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, Input, Menu, Skeleton, useRadios, useToast } from "../../ui/index.ts"
import { deviceZone } from "../agents/data.ts"
import { KindCards } from "../bot/KindCards.tsx"
import { RecipeFields } from "../bot/RecipeFields.tsx"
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
  Words,
} from "../bot/settings/parts.tsx"
import { loadMePage } from "../settings/data.ts"
import { LinkBox, useConnectLink } from "../settings/pages.tsx"
import { modeLimitNote, modeNote, runSetting } from "./BotFields.tsx"
import { Gallery, LinkPage, useGallery } from "./Gallery.tsx"
import { Field, NavRow, useAllGroups, usePageFocus, usePhone, Window } from "./parts.tsx"
import { Preview, ReadPage } from "./Preview.tsx"
import { Shown } from "./TemplateText.tsx"

type NewBotSheet = Extract<Sheet, { _tag: "NewBot" }>

/** One page back; null on the first one. */
export const backInNewBot = (s: NewBotSheet): NewBotSheet | null => {
  const [first, ...rest] = s.pages
  return rest.length === 0 ? null : { ...s, pages: [first, ...rest.slice(0, -1)] }
}

const pageKey = (page: NewBotPage) =>
  page._tag === "preview"
    ? `preview ${templateKey(page.ref)}`
    : page._tag === "read"
      ? `read ${page.place.part} ${page.place.file} ${page.place.line}`
      : page._tag

// ---- step 1: who it is for, and what it starts from ------------------------------------------------------

const KindPage = ({
  form,
  set,
  template,
  dropTemplate,
  go,
  titleRef,
}: {
  form: NewBotForm
  set: (patch: Partial<NewBotForm>) => void
  template: TemplatePreview | null
  dropTemplate: () => void
  go: (page: NewBotPage) => void
  titleRef: Ref<HTMLHeadingElement>
}) => {
  const { store } = useSessionState()
  const loading = useAllGroups()
  const groups = homeGroupChoices(store)
  // The only Group there is, once they are all here.
  const only = loading ? null : (onlyChoice(groups)?.group.id ?? null)
  useEffect(() => {
    if (form.kind === "group" && form.homeGroupId === null && only) set({ homeGroupId: only })
  }, [form.kind, only])
  const [asked, setAsked] = useState(false)
  const missing = form.kind === "group" && form.homeGroupId === null
  const next = (page: NewBotPage) => (missing ? setAsked(true) : go(page))
  return (
    <Page
      footer={
        template ? (
          <Button variant="primary" className="max-md:h-11 max-md:flex-1" onClick={() => next({ _tag: "make" })}>
            {t("newBot.next")}
          </Button>
        ) : undefined
      }
    >
      <PageHead titleRef={titleRef} title={t("botKind.title")} lead={t("newBot.kindLead")} />
      <KindCards value={form.kind} change={(kind) => set({ kind })} />
      {form.kind === "group" ? (
        <div className="mt-2.5 flex flex-col gap-2">
          {groups.length === 0 && loading ? (
            <div role="status" aria-label={t("common.loading")}>
              <Skeleton className="h-12 rounded-xl" />
            </div>
          ) : groups.length === 0 ? (
            <Note>{t("newBot.noGroups")}</Note>
          ) : (
            <List>
              <li>
                <PickRow
                  title={t("newBot.whichGroup")}
                  value={form.homeGroupId ?? ""}
                  options={[
                    ...(form.homeGroupId === null ? [{ value: "", label: t("newBot.choose") }] : []),
                    ...groups.map((g) => ({ value: g.group.id as string, label: g.group.name })),
                  ]}
                  pick={(id) => id !== "" && set({ homeGroupId: id as never })}
                />
              </li>
            </List>
          )}
          {asked && missing && groups.length > 0 ? (
            <p role="alert" className="text-[13px] text-[var(--danger)]">
              {t("newBot.need.group")}
            </p>
          ) : null}
        </div>
      ) : null}
      <Heading>{t("newBot.startFrom")}</Heading>
      {template ? (
        <List>
          <li className={rowClass}>
            <Words
              title={
                <span dir="auto">
                  <Shown text={template.package.name} />
                </span>
              }
              sub={t("newBot.fromTemplate")}
            />
            <SmallButton label={t("newBot.dropTemplate")} onClick={dropTemplate}>
              {t("newBot.change")}
            </SmallButton>
          </li>
        </List>
      ) : (
        <List>
          <li>
            <NavRow
              icon="edit"
              title={t("newBot.scratch")}
              sub={t("newBot.scratchHint")}
              onClick={() => next({ _tag: "make" })}
            />
          </li>
          <li>
            <NavRow
              icon="file"
              title={t("newBot.template")}
              sub={t("newBot.templateHint")}
              onClick={() => next({ _tag: "gallery" })}
            />
          </li>
        </List>
      )}
    </Page>
  )
}

// ---- step 2: the computer, and the rest --------------------------------------------------------------------

/** My computers by name, each with whether it is connected now. Nothing is picked for me among several. */
const Computers = ({
  computers,
  value,
  pick,
}: {
  computers: ReadonlyArray<Connector>
  value: string | null
  pick: (id: string) => void
}) => {
  const radio = useRadios(
    computers.map((c) => c.id as string),
    value,
    pick,
  )
  return (
    <div
      role="radiogroup"
      aria-label={t("new.computer")}
      className="flex flex-col divide-y divide-[var(--rule)] overflow-hidden rounded-xl border border-[var(--rule)]"
    >
      {computers.map((c, i) => (
        <button
          key={c.id}
          {...radio(i)}
          data-computer={c.id}
          className={cn(rowClass, focusRing, "transition-colors hover:bg-[var(--hover)]")}
        >
          <span
            aria-hidden="true"
            className={cn(
              "h-4 w-4 shrink-0 rounded-full",
              c.id === value ? "border-[5px] border-[var(--accent)]" : "border-[1.5px] border-[var(--muted)]",
            )}
          />
          <Words
            title={
              <span className="inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn("h-2 w-2 rounded-full", c.online ? "bg-[var(--ok)]" : "bg-[var(--muted)]")}
                />
                <span dir="auto">{c.name}</span>
              </span>
            }
            sub={t(c.online ? "newBot.online" : "newBot.offline")}
          />
        </button>
      ))}
    </div>
  )
}

/** The command that connects a computer; the new one shows up in the list by itself. */
const Connect = ({ first }: { first: boolean }) => {
  const { link, expired, create } = useConnectLink()
  if (link)
    return (
      <div className="rounded-xl border border-[var(--rule)] p-3.5" aria-live="polite">
        <LinkBox link={link} expired={expired} lead={t("runThis")} onNew={() => void create()} />
        <p className="mt-2 text-[12.5px] text-[var(--muted)]">{t("newBot.connectWaits")}</p>
      </div>
    )
  return first ? (
    <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-[var(--rule-strong)] p-4">
      <p className="text-sm">{t("newBot.noComputer")}</p>
      <Button variant="primary" className="max-md:h-11" onClick={() => void create()}>
        <Icon name="laptop" size={16} />
        {t("newBot.connect")}
      </Button>
    </div>
  ) : (
    <button
      type="button"
      className={cn(
        "mt-1 inline-flex min-h-9 items-center gap-1.5 self-start rounded-md text-[13px] text-[var(--accent)] max-md:min-h-11",
        focusRing,
      )}
      onClick={() => void create()}
    >
      <Icon name="plus" size={14} />
      {t("newBot.connectAnother")}
    </button>
  )
}

const MakePage = ({
  form,
  set,
  template,
  busy,
  error,
  create,
  cancel,
  titleRef,
}: {
  form: NewBotForm
  set: (patch: Partial<NewBotForm>) => void
  template: TemplatePreview | null
  busy: boolean
  /** Why the last try didn't work. */
  error: string | null
  create: () => void
  cancel: () => void
  titleRef: Ref<HTMLHeadingElement>
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const [asked, setAsked] = useState(false)
  /** The handle follows the name until it is typed. */
  const handleTyped = useRef(form.handle !== "" && form.handle !== botHandleInput(form.displayName))
  const sections = useRef<Partial<Record<string, HTMLDivElement | null>>>({})
  const computers = store.connectors
  const computer = computers.find((c) => c.id === form.connectorId) ?? null

  // The only computer is the choice; one that is gone isn't any more.
  const only = onlyChoice(computers)?.id ?? null
  useEffect(() => {
    if (computer === null && form.connectorId !== only) set({ connectorId: only, projectId: null, model: null })
  }, [computer === null, only])
  const id = computer?.id
  useEffect(() => {
    if (!id) return
    const known = session.getState().store
    if (!known.projects[id])
      session
        .call("connectors.projects", { connectorId: id })
        .then((projects) => session.update((s) => ({ ...s, projects: { ...s.projects, [id]: projects } })))
        .catch(() => {})
    if (!known.models[id])
      session
        .call("connectors.models", { connectorId: id })
        .then((models) => session.update((s) => ({ ...s, models: { ...s.models, [id]: models } })))
        .catch(() => {})
  }, [session, id, computer?.online])

  const places = computer && placesOn(computer, template)
  const projects = store.projects[id ?? ""]
  useEffect(() => {
    const one = onlyChoice(projects ?? [])
    if (form.place === "project" && form.projectId === null && one) set({ projectId: one.id })
  }, [form.place, projects])

  const models = store.models[id ?? ""] ?? []
  const model = models.find((x) => modelKey(x.selection) === modelKey(form.model))
  const mode = form.runtimeMode
  const modes = offeredModes(store, model)
  const gap = newBotGap(form, computer, template)
  const submit = () => {
    setAsked(true)
    if (gap === null) return create()
    const at = sections.current[gap === "place" ? "computer" : gap]
    void at?.scrollIntoView?.({ block: "center" })
    const control = at?.querySelector?.("input, [role=radio][tabindex='0'], button") as HTMLElement | null | undefined
    control?.focus?.({ preventScroll: true })
  }
  const at = (key: string) => (el: HTMLDivElement | null) => {
    sections.current[key] = el
  }
  const problem = (key: typeof gap) =>
    asked && gap === key ? (
      <p role="alert" className="mt-1.5 text-[13px] text-[var(--danger)]">
        {t(`newBot.need.${key!}`)}
      </p>
    ) : null

  return (
    <Page
      footer={
        <>
          <Button variant="primary" className="max-md:h-11 max-md:flex-1" disabled={busy} onClick={submit}>
            {t(busy ? "newBot.creating" : "newBot.create")}
          </Button>
          <Button className="max-md:h-11" onClick={cancel}>
            {t("common.cancel")}
          </Button>
        </>
      }
    >
      <PageHead titleRef={titleRef} title={t("newBot.whereTitle")} lead={t("newBot.whereLead")} />
      {error ? (
        <div role="alert" className="mb-3">
          <Note>
            <span dir="auto">{error}</span>
          </Note>
        </div>
      ) : null}
      {template ? (
        <div className="mb-5">
          <Note tone="info">{t("newBot.templateNote", { name: iso(template.package.name) })}</Note>
        </div>
      ) : null}

      <div ref={at("computer")} className="[&>div:first-child]:mt-0">
        <Heading>{t("new.computer")}</Heading>
        <div className="flex flex-col gap-2">
          {computers.length > 0 ? (
            <Computers
              computers={computers}
              value={form.connectorId}
              pick={(connectorId) => {
                if (connectorId !== form.connectorId) set({ connectorId, projectId: null, model: null })
              }}
            />
          ) : null}
          {problem("computer")}
          <Connect first={computers.length === 0} />
        </div>
        {computer && places && !places.own ? (
          <div className="mt-2">
            <Note>{t(places.project ? "newBot.oldComputer" : "newBot.oldForSkills")}</Note>
          </div>
        ) : null}
        {gap === "place" && places?.project === false ? null : problem("place")}
      </div>

      {computer && places && (places.own || places.project) ? (
        <div ref={at("project")}>
          <Heading>{t("newBot.place")}</Heading>
          {places.own && places.project ? (
            <RadioRows
              label={t("newBot.place")}
              value={form.place}
              options={[
                { value: "own", title: t("newBot.own"), sub: t("newBot.ownHint") },
                { value: "project", title: t("newBot.project"), sub: t("newBot.projectHint") },
              ]}
              pick={(place) => set({ place })}
            />
          ) : places.own ? (
            <List>
              <li className={rowClass}>
                <Words title={t("newBot.own")} sub={t("newBot.ownForSkills")} />
              </li>
            </List>
          ) : null}
          {form.place === "project" ? (
            <div className="mt-2.5">
              {projects?.length === 0 ? (
                <Note tone="info">{t("newBot.noProjects")}</Note>
              ) : projects === undefined ? (
                computer.online ? (
                  <div role="status" aria-label={t("common.loading")}>
                    <Skeleton className="h-12 rounded-xl" />
                  </div>
                ) : (
                  <Note tone="info">{t("newBot.projectsOffline")}</Note>
                )
              ) : (
                <List>
                  <li>
                    <PickRow
                      title={t("new.project")}
                      value={form.projectId ?? ""}
                      options={[
                        ...(form.projectId === null ? [{ value: "", label: t("newBot.choose") }] : []),
                        ...projects.map((p) => ({ value: p.id as string, label: `${p.name} (${p.path})` })),
                      ]}
                      pick={(v) => v !== "" && set({ projectId: v })}
                    />
                  </li>
                </List>
              )}
              {problem("project")}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-6 grid gap-3 md:grid-cols-2">
        <div ref={at("name")}>
          <Field label={t("new.name")}>
            <Input
              placeholder="Atlas"
              maxLength={60}
              dir="auto"
              aria-invalid={asked && gap === "name" ? true : undefined}
              className="max-md:h-11 max-md:text-[16px]"
              value={form.displayName}
              onChange={(e) => {
                const displayName = e.currentTarget.value
                set({ displayName, ...(handleTyped.current ? {} : { handle: botHandleInput(displayName) }) })
              }}
            />
          </Field>
          {problem("name")}
        </div>
        <div ref={at("handle")}>
          <Field label={t("auth.handle")} hint={t("newBot.handleHint")}>
            <Input
              placeholder="atlas"
              maxLength={30}
              dir="ltr"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={asked && gap === "handle" ? true : undefined}
              className="max-md:h-11 max-md:text-[16px]"
              value={form.handle}
              onChange={(e) => {
                handleTyped.current = e.currentTarget.value !== ""
                set({ handle: botHandleInput(e.currentTarget.value) })
              }}
            />
          </Field>
          {problem("handle")}
        </div>
      </div>

      <Heading>{t("bs.permissions")}</Heading>
      <List>
        <li>
          <Menu
            label={t("bs.permissions")}
            items={modes.map((m) => ({ value: m, label: t(`bs.mode.${m}`), checked: m === mode }))}
            onPick={(v) => set(runSetting(store, form.connectorId ?? "", "runtimeMode", v))}
            trigger={
              <button
                type="button"
                data-mode={mode}
                aria-label={`${t("bs.permissions")}: ${t(`bs.mode.${mode}`)}`}
                className={cn(rowClass, focusRing, "min-h-[60px] transition-colors hover:bg-[var(--hover)]")}
              >
                <Words title={t(`bs.mode.${mode}`)} sub={t(`bs.mode.${mode}Hint`)} />
                <span className="flex shrink-0 items-center gap-1 text-[13px] text-[var(--ink-2)]">
                  {t("newBot.change")}
                  <Icon name="chevronDown" size={14} className="text-[var(--muted)]" />
                </span>
              </button>
            }
          />
        </li>
      </List>
      {[modeLimitNote(store, "bs.mode"), modeNote(store, form.connectorId ?? "", mode, form.model)].map((note, i) =>
        note ? (
          <p key={i} role="note" className="mt-2 text-[12.5px] text-[var(--muted)]">
            {note}
          </p>
        ) : null,
      )}

      <Heading>{t("model.title")}</Heading>
      <List>
        <li>
          <PickRow
            title={t("model.title")}
            value={model ? modelKey(model.selection) : "default"}
            options={[
              { value: "default", label: t("newBot.modelDefault") },
              ...models.map((x) => ({ value: modelKey(x.selection), label: `${x.label} · ${x.provider}` })),
            ]}
            pick={(v) => set(runSetting(store, form.connectorId ?? "", "model", v))}
          />
        </li>
      </List>

      {template ? null : (
        <More title={t("newBot.recipe")} open={form.soul !== "" || form.instructions !== ""}>
          <RecipeFields soul={form.soul} instructions={form.instructions} change={(f, v) => set({ [f]: v })} />
        </More>
      )}
    </Page>
  )
}

// ---- the window --------------------------------------------------------------------------------------------

export const NewBot = ({ s }: { s: NewBotSheet }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const phone = usePhone()
  const gallery = useGallery()
  const page = s.pages.at(-1)!
  const titleRef = usePageFocus(pageKey(page))
  const [form, setForm] = useState<NewBotForm>(() => ({
    ...EMPTY_NEW_BOT,
    ...(s.homeGroupId ? { kind: "group", homeGroupId: s.homeGroupId as never } : {}),
  }))
  /** What was picked to make the Bot from, exactly as it was shown. */
  const [template, setTemplate] = useState<TemplatePreview | null>(null)
  /** Templates as they were last shown, by key. */
  const [previews, setPreviews] = useState<Readonly<Record<string, TemplatePreview | { readonly error: string }>>>({})
  /** Previews that came with their content (a link, a file, a newer version): not asked for again. */
  const given = useRef(new Set<string>())
  /** The one that turned out to be another version when the Bot was made. */
  const [changed, setChanged] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => void loadMePage(session).catch(() => {}), [session])
  // A mode that can't run on the model picked, or is above the server's limit, becomes the one that would run.
  const model = store.models[form.connectorId ?? ""]?.find((x) => modelKey(x.selection) === modelKey(form.model))
  const runs = modeThatRuns(store, cappedMode(store, form.runtimeMode), model)
  // Where only one of the two places is possible on this computer, it is that one; my own choice is kept for another.
  const computer = store.connectors.find((c) => c.id === form.connectorId)
  const places = computer && placesOn(computer, template)
  const place = !places || places[form.place] ? form.place : places.own ? "own" : "project"
  const shown: NewBotForm = { ...form, runtimeMode: runs, place }

  const set = (patch: Partial<NewBotForm>) => setForm((f) => ({ ...f, ...patch }))
  const go = (next: NewBotPage) => openSheet({ ...s, pages: [...s.pages, next] })
  const before = backInNewBot(s)
  const back = () => openSheet(before)

  const load = (ref: TemplateRef) => {
    const key = templateKey(ref)
    session
      .run((call) => loadTemplate(call, ref))
      .then(
        (got) => setPreviews((p) => ({ ...p, [key]: got })),
        (e: Error) => setPreviews((p) => ({ ...p, [key]: { error: e.message } })),
      )
  }
  const open = (ref: TemplateRef) => {
    setChanged(null)
    // The gallery's own are asked for again each time: what is shown is what the Bot is made from.
    given.current.delete(templateKey(ref))
    setPreviews(({ [templateKey(ref)]: _, ...rest }) => rest)
    go({ _tag: "preview", ref })
  }
  const give = (found: TemplatePreview) => {
    given.current.add(templateKey(found.ref))
    setPreviews((p) => ({ ...p, [templateKey(found.ref)]: found }))
  }
  const show = (found: TemplatePreview) => {
    setChanged(null)
    give(found)
    go({ _tag: "preview", ref: found.ref })
  }
  const ref = page._tag === "preview" || page._tag === "read" ? page.ref : null
  const key = ref && templateKey(ref)
  const loaded = key ? previews[key] : undefined
  useEffect(() => {
    if (ref && key && previews[key] === undefined && !given.current.has(key)) load(ref)
  }, [key, loaded === undefined])
  const preview = loaded && !("error" in loaded) ? loaded : null

  /** From the preview on: the computer when the kind was picked already, else the first question. */
  const use = (picked: TemplatePreview) => {
    if (!canUseTemplate(picked)) return
    setTemplate(picked)
    setError(null)
    const { name } = picked.package
    set({
      displayName: name,
      handle: botHandleInput(name),
      soul: "",
      instructions: "",
      ...(picked.needsOwnFolder ? { place: "own" as const, projectId: null } : {}),
    })
    const asked = s.pages.some((p) => p._tag === "kind")
    openSheet({ ...s, pages: asked ? [{ _tag: "kind" }, { _tag: "make" }] : [...s.pages, { _tag: "kind" }] })
  }

  /** The template may be another version by now, or taken down: shows it as it is, to be read again. */
  const showNewer = async (): Promise<boolean> => {
    const now = template && (await session.run((call) => templateChangedTo(call, template)).catch(() => null))
    if (!now) return false
    setTemplate(null)
    give(now)
    setChanged(templateKey(now.ref))
    const from = s.pages.filter((p) => p._tag !== "make" && p._tag !== "preview" && p._tag !== "read")
    openSheet({ ...s, pages: [...from, { _tag: "preview", ref: now.ref }] as never })
    return true
  }

  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      if (await showNewer()) return
      const bot = await session.run((call) => createBot(call, shown, template, deviceZone()))
      const task = template?.package.firstTask ?? null
      void loadMePage(session).catch(() => {})
      // A server from before kinds makes a Bot for everywhere, whatever was asked.
      if (bot.kind !== shown.kind) toast(t("gal.updateServer"))
      const room = bot.kind === "group" ? await roomOf(bot) : null
      if (room) {
        openSheet(null)
        if (task) offerTask(room.conversationId, `@${bot.handle} ${task}`)
        void navigate(roomHref(room.groupId, room.roomId))
      } else if (bot.kind !== "group") {
        const chat = await session.call("bots.openChat", { botId: bot.id })
        openSheet(null)
        if (task) {
          offerTask(chat.id, task)
          // On a phone a threads chat opens on its last Thread: this one is for a new one.
          if (phone && bot.chatMode === "threads") setUi({ startingThread: chat.id })
        }
        void navigate(conversationHref(chat.id))
      } else openSheet(null)
    } catch (e) {
      if (!(await showNewer())) setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  /** The Group's first room; the Group is asked for when it isn't loaded. */
  const roomOf = async (bot: Parameters<typeof firstRoomOf>[1]) => {
    const known = firstRoomOf(session.getState().store, bot)
    if (known || bot.homeGroupId === null) return known
    const view = await session.call("groups.get", { groupId: bot.homeGroupId }).catch(() => null)
    return view && firstRoomOf({ groups: { [view.group.id]: view } } as never, bot)
  }

  const read = (place: TemplatePlace) => ref && go({ _tag: "read", ref, place })
  const label = before?.pages.at(-1)?._tag
  return (
    <Window
      title={t(page._tag === "kind" || page._tag === "make" ? "newBot.title" : "gal.gallery")}
      back={before && back}
      backLabel={t(
        label === "gallery"
          ? "gal.all"
          : label === "kind"
            ? "botKind.title"
            : label === "link"
              ? "gal.linkTitle"
              : label === "preview"
                ? "gal.preview"
                : "common.back",
      )}
      place={pageKey(page)}
    >
      {page._tag === "kind" ? (
        <KindPage
          form={form}
          set={set}
          template={template}
          dropTemplate={() => {
            setTemplate(null)
            set({ displayName: "", handle: "" })
          }}
          go={go}
          titleRef={titleRef}
        />
      ) : page._tag === "make" ? (
        <MakePage
          form={shown}
          set={set}
          template={template}
          busy={busy}
          error={error}
          create={() => void create()}
          cancel={() => openSheet(before)}
          titleRef={titleRef}
        />
      ) : page._tag === "gallery" ? (
        <Gallery state={gallery} open={open} openLink={() => go({ _tag: "link" })} />
      ) : page._tag === "link" ? (
        <LinkPage open={show} titleRef={titleRef} />
      ) : preview === null ? (
        <Page>
          {loaded && "error" in loaded ? (
            <Note action={<SmallButton onClick={() => load(page.ref)}>{t("bs.retry")}</SmallButton>}>
              {t("gal.cantOpen")} <span dir="auto">{loaded.error}</span>
            </Note>
          ) : (
            <div role="status" aria-label={t("common.loading")} className="flex flex-col gap-3">
              <Skeleton className="h-14 rounded-xl" />
              <Skeleton className="h-12 rounded-xl" />
              <Skeleton className="h-48 rounded-xl" />
            </div>
          )}
        </Page>
      ) : page._tag === "preview" ? (
        <Preview
          template={preview}
          changed={changed === key}
          go={read}
          use={() => use(preview)}
          back={before ? back : () => openSheet(null)}
          titleRef={titleRef}
        />
      ) : (
        <ReadPage pkg={preview.package} place={page.place} titleRef={titleRef} />
      )}
    </Window>
  )
}

/** The template's first task in the composer, unless something is written there; its owner sends it, or not. */
const offerTask = (conversationId: string, task: string) => {
  if (!getUi().drafts[conversationId]?.trim()) setDraft(conversationId, task)
}

/** `/bots/t/:id`: the template's preview over my chats. */
export const BotTemplateRoute = ({ id }: { id: string }) => {
  useEffect(() => {
    openSheet({ _tag: "NewBot", pages: [{ _tag: "preview", ref: { _tag: "server", id: id as never } }] })
    goHome()
  }, [id])
  return null
}
