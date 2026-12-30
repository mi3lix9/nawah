// New Bot's four questions, one page each: what it does, who it is for, its name and face, and the computer it works on.
import {
  botHandleInput,
  computerPowers,
  everyoneRights,
  groupPowers,
  homeGroupChoices,
  isBotHandle,
  modeForOthers,
  modelKey,
  type NewBotForm,
  newBotGap,
  offeredModes,
  onlyChoice,
  placesOn,
} from "@nawah/client"
import {
  aiCompanyOf,
  type Bot,
  MAX_INSTRUCTIONS,
  MAX_SOUL,
  type RuntimeMode,
  type TemplatePreview,
} from "@nawah/contracts"
import { type Ref, useEffect, useRef, useState } from "react"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Avatar, Button, cn, Failed, Field, Icon, type IconName, Skeleton, useRadios } from "../../ui/index.ts"
import { press } from "../../ui/press.ts"
import { loadModels, loadProjects, useLoad } from "../agents/data.ts"
import { AvatarPicker } from "../bot/avatar/AvatarPicker.tsx"
import { KindCards } from "../bot/KindCards.tsx"
import { Powers } from "../bot/Powers.tsx"
import { ModeNotes } from "../bot/settings/modes.tsx"
import {
  ComputerName,
  Heading,
  List,
  More,
  NoRows,
  Note,
  Page,
  PageHead,
  PickRow,
  RadioRows,
  rowClass,
  SmallButton,
  TextArea,
  TextButton,
  Words,
} from "../bot/settings/parts.tsx"
import { pickPhoto } from "../settings/photo.ts"
import { BOT_COLOR, useLook } from "../shell/avatars.tsx"
import { ModelsNote, runSetting } from "./BotFields.tsx"
import { useAllGroups } from "./parts.tsx"
import { Shown } from "./TemplateText.tsx"
import { RADIOS } from "../../ui/radio.ts"

interface StepProps {
  readonly form: NewBotForm
  readonly set: (patch: Partial<NewBotForm>) => void
  readonly template: TemplatePreview | null
  readonly next: () => void
  readonly titleRef: Ref<HTMLHeadingElement>
}

const Next = ({ onClick }: { onClick: () => void }) => (
  <Button variant="main" className="min-w-45" onClick={onClick}>
    {t("newBot.next")}
  </Button>
)

// ---- 1: what it does ------------------------------------------------------------------------------------

const IDEAS: ReadonlyArray<readonly ["morning" | "remind" | "search" | "write", IconName]> = [
  ["morning", "sun"],
  ["remind", "bell"],
  ["search", "search"],
  ["write", "edit"],
]

export const JobStep = ({ form, set, next, titleRef, gallery }: StepProps & { gallery: () => void }) => {
  const [asked, setAsked] = useState(false)
  const empty = form.instructions.trim() === ""
  const picked = IDEAS.find(([key]) => form.instructions === t(`idea.${key}.job`))?.[0] ?? null
  const radio = useRadios(
    IDEAS.map(([key]) => key),
    picked,
    (key) => set({ instructions: t(`idea.${key}.job`) }),
  )
  return (
    <Page footer={<Next onClick={() => (empty ? setAsked(true) : next())} />}>
      <PageHead titleRef={titleRef} title={t("newBot.jobTitle")} lead={t("newBot.jobLead")} />
      <TextArea
        label={t("newBot.jobTitle")}
        hideLabel
        rows={4}
        max={MAX_INSTRUCTIONS}
        placeholder={t("newBot.jobSuch")}
        value={form.instructions}
        onChange={(instructions) => set({ instructions })}
        error={asked && empty ? t("newBot.need.job") : null}
      />
      <Heading>{t("newBot.ideas")}</Heading>
      <div role={RADIOS} aria-label={t("newBot.ideas")} className="grid grid-cols-2 gap-2 max-md:grid-cols-1">
        {IDEAS.map(([key, icon], i) => (
          <button
            key={key}
            {...radio(i)}
            className={cn(
              "flex min-h-row items-center gap-3 rounded-card border-2 px-3 py-2 text-start",
              press,
              key === picked ? "border-accent bg-accent-soft" : "border-transparent bg-surface-2",
            )}
          >
            <Icon name={icon} size={22} className="text-ink-2" />
            <span className="flex min-w-0 flex-col">
              <span className="text-name font-semibold">{t(`idea.${key}`)}</span>
              <span className="text-meta text-muted">{t(`idea.${key}.sub`)}</span>
            </span>
          </button>
        ))}
      </div>
      <TextButton icon="file" onClick={gallery}>
        {t("newBot.allTemplates")}
      </TextButton>
      <More title={t("newBot.more")} open={form.soul !== ""}>
        <TextArea
          label={t("recipe.soul")}
          hint={t("recipe.soulHint")}
          rows={3}
          max={MAX_SOUL}
          value={form.soul}
          onChange={(soul) => set({ soul })}
        />
      </More>
    </Page>
  )
}

// ---- 2: who it is for -----------------------------------------------------------------------------------

export const WhoStep = ({
  form,
  set,
  template,
  next,
  titleRef,
  dropTemplate,
}: StepProps & { dropTemplate: () => void }) => {
  const { store } = useSessionState()
  const { loading, failed, retry } = useAllGroups()
  const groups = homeGroupChoices(store)
  // The only Group there is, once they are all here.
  const only = loading || failed ? null : (onlyChoice(groups)?.group.id ?? null)
  useEffect(() => {
    if (form.kind === "group" && form.homeGroupId === null && only) set({ homeGroupId: only })
  }, [form.kind, only])
  const [asked, setAsked] = useState(false)
  const missing = form.kind === "group" && form.homeGroupId === null
  return (
    <Page footer={<Next onClick={() => (missing ? setAsked(true) : next())} />}>
      <PageHead titleRef={titleRef} title={t("newBot.whoTitle")} lead={t("newBot.kindLead")} />
      {template ? (
        <div className="mb-3">
          <List>
            <li className={rowClass}>
              <Icon name="file" size={22} className="text-ink-2" />
              <Words
                title={
                  <span dir="auto">
                    <Shown text={template.package.name} />
                  </span>
                }
                sub={t("newBot.fromTemplate")}
              />
              <SmallButton label={t("newBot.dropTemplate")} onClick={dropTemplate}>
                {t("bs.change")}
              </SmallButton>
            </li>
          </List>
        </div>
      ) : null}
      <KindCards value={form.kind} change={(kind) => set({ kind })} />
      {form.kind === "group" ? (
        <div className="mt-3 flex flex-col gap-2">
          {groups.length === 0 && loading ? (
            <div role="status" aria-label={t("common.loading")}>
              <Skeleton className="h-14 rounded-card" />
            </div>
          ) : groups.length === 0 && failed ? (
            <Failed onRetry={retry} />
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
          {asked && missing && groups.length > 0 ? <Wrong>{t("newBot.need.group")}</Wrong> : null}
        </div>
      ) : null}
    </Page>
  )
}

const Wrong = ({ children }: { children: string }) => (
  <p role="alert" className="m-0 px-1 text-sub font-semibold text-danger">
    {children}
  </p>
)

// ---- 3: its name and face ---------------------------------------------------------------------------------

/** A name in letters a handle can't have still gets one, so nobody has to know what a handle is. */
const handleFor = (name: string, form: NewBotForm) => {
  const made = botHandleInput(name)
  if (isBotHandle(made)) return made
  const base = botHandleInput(made || form.avatar?.definition.id || "bot").slice(0, 24) || "bot"
  return `${base}_${Math.floor(100 + Math.random() * 900)}`
}

export const NameStep = ({
  form,
  set,
  next,
  titleRef,
  photo,
  setPhoto,
  templatePhoto,
}: StepProps & {
  /** A photo of mine for it, base64 JPEG. */
  photo: string | null
  setPhoto: (photo: string | null) => void
  templatePhoto: string | null
}) => {
  const [asked, setAsked] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** The handle follows the name until it is typed. */
  const typed = useRef(form.handle !== "" && form.handle !== botHandleInput(form.displayName))
  const noName = form.displayName.trim() === ""
  const badHandle = !noName && !isBotHandle(form.handle)
  const upload = async () => {
    setProblem(null)
    const r = await pickPhoto().catch(() => ({ problem: "notImage" as const }))
    if (!r) return
    if ("problem" in r) return setProblem(t(r.problem === "notImage" ? "wallpaperNotImage" : "wallpaperTooBig"))
    setPhoto(r.data)
    set({ avatar: null })
  }
  const go = () => {
    if (noName) return setAsked(true)
    if (typed.current && badHandle) return setAsked(true)
    if (badHandle) set({ handle: handleFor(form.displayName, form) })
    next()
  }
  return (
    <Page footer={<Next onClick={go} />}>
      <PageHead titleRef={titleRef} title={t("newBot.nameTitle")} lead={t("newBot.nameLead")} />
      <div className="mb-4 flex items-start gap-4">
        <Avatar
          name={form.displayName}
          color={BOT_COLOR}
          bot
          size={88}
          photo={photo ? `data:image/jpeg;base64,${photo}` : templatePhoto}
          {...useLook(form.avatar, "follow")}
        />
        <div className="min-w-0 flex-1">
          <Field
            label={t("new.name")}
            maxLength={60}
            value={form.displayName}
            onChange={(displayName) =>
              set({ displayName, ...(typed.current ? {} : { handle: botHandleInput(displayName) }) })
            }
            error={asked && noName ? t("newBot.need.name") : null}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) go()
            }}
          />
        </div>
      </div>
      <AvatarPicker
        value={form.avatar}
        pick={(avatar) => {
          setPhoto(null)
          set({ avatar })
        }}
      />
      <TextButton icon="camera" onClick={() => void upload()}>
        {t("newBot.photo")}
      </TextButton>
      {problem ? <Wrong>{problem}</Wrong> : null}
      <More title={t("newBot.more")} open={asked && badHandle}>
        <Field
          label={t("auth.handle")}
          hint={t("newBot.handleHint")}
          maxLength={30}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          value={form.handle}
          onChange={(v) => {
            typed.current = v !== ""
            set({ handle: botHandleInput(v) })
          }}
          error={asked && badHandle ? t("newBot.need.handle") : null}
        />
      </More>
    </Page>
  )
}

// ---- 4: the computer --------------------------------------------------------------------------------------

export const ComputerStep = ({
  form,
  runs,
  set,
  template,
  busy,
  error,
  next: create,
  connect,
  titleRef,
}: StepProps & {
  /** The mode that runs on the model picked; the form keeps the one chosen. */
  runs: RuntimeMode
  busy: boolean
  /** Why the last try didn't work. */
  error: string | null
  connect: () => void
}) => {
  const { store } = useSessionState()
  const [asked, setAsked] = useState(false)
  const computers = store.connectors
  const computer = computers.find((c) => c.id === form.connectorId) ?? null
  // The only computer is the choice; one that is gone isn't any more.
  const only = onlyChoice(computers)?.id ?? null
  useEffect(() => {
    if (computer === null && form.connectorId !== only) set({ connectorId: only, projectId: null, model: null })
  }, [computer === null, only])
  const id = computer?.id
  useLoad(id ?? null, loadModels)
  const load = useLoad(form.place === "project" && id ? id : null, loadProjects)
  const places = computer && placesOn(computer, template)
  const projects = store.projects[id ?? ""]
  useEffect(() => {
    const one = onlyChoice(projects ?? [])
    if (form.place === "project" && form.projectId === null && one) set({ projectId: one.id })
  }, [form.place, projects])
  const models = store.models[id ?? ""] ?? []
  const model = models.find((x) => modelKey(x.selection) === modelKey(form.model))
  const modes = offeredModes(store, model)
  /** What Bot settings would say about the mode, before there is a Bot. */
  const asBot = { runtimeMode: form.runtimeMode, connectorId: id ?? "", model: form.model } as Bot
  const gap = newBotGap(form, computer, template)
  const home = form.kind === "group" && form.homeGroupId ? store.groups[form.homeGroupId] : undefined
  const problem = (key: NonNullable<typeof gap>) =>
    asked && gap === key ? <Wrong>{t(`newBot.need.${key}`)}</Wrong> : null

  if (computers.length === 0)
    return (
      <Page
        footer={
          <Button variant="main" className="min-w-45" onClick={connect}>
            <Icon name="laptop" size={20} />
            {t("newBot.connect")}
          </Button>
        }
      >
        <PageHead titleRef={titleRef} title={t("newBot.whereTitle")} lead={t("newBot.whereLead")} />
        <Note tone="info" icon="laptop">
          {t("newBot.noComputer")}
        </Note>
      </Page>
    )
  return (
    <Page
      footer={
        <Button
          variant="main"
          className="min-w-45"
          busy={busy}
          onClick={() => (gap === null ? create() : setAsked(true))}
        >
          {t(busy ? "newBot.creating" : "newBot.create")}
        </Button>
      }
    >
      <PageHead titleRef={titleRef} title={t("newBot.whereTitle")} lead={t("newBot.whereLead")} />
      <RadioRows
        label={t("bs.computer")}
        // Nothing is picked for me among several.
        value={form.connectorId ?? ""}
        options={computers.map((c) => ({
          value: c.id as string,
          title: <ComputerName name={c.name} online={c.online} />,
          sub: t(c.online ? "newBot.on" : "newBot.off"),
        }))}
        pick={(connectorId) => {
          if (connectorId !== form.connectorId) set({ connectorId, projectId: null, model: null })
        }}
      />
      {problem("computer")}
      <TextButton icon="plus" onClick={connect}>
        {t("newBot.connectAnother")}
      </TextButton>
      {computer && places && !places.own ? (
        <Note>{t(places.project ? "bs.updateConnector" : "newBot.oldForSkills")}</Note>
      ) : null}
      {gap === "place" && places?.project === false ? null : problem("place")}
      <div className="mt-2">
        <Note tone="info">{t(`newBot.asks.${runs}`)}</Note>
      </div>
      <More title={t("newBot.more")} open={form.place === "project"}>
        <List>
          <li>
            <PickRow
              title={t("newBot.whenAsks")}
              value={runs}
              options={modes.map((m) => ({ value: m, label: t(`bs.mode.${m}`) }))}
              pick={(v) => set(runSetting(store, form.connectorId ?? "", "runtimeMode", v))}
            />
          </li>
          {places?.own && places.project ? (
            <li>
              <PickRow
                title={t("newBot.files")}
                value={form.place}
                options={[
                  { value: "own", label: t("bs.folder") },
                  { value: "project", label: t("bs.project") },
                ]}
                pick={(place) => set({ place: place as "own" | "project" })}
              />
            </li>
          ) : null}
          {form.place === "project" && projects && projects.length > 0 ? (
            <li>
              <PickRow
                title={t("bs.projectName")}
                value={form.projectId ?? ""}
                options={[
                  ...(form.projectId === null ? [{ value: "", label: t("newBot.choose") }] : []),
                  ...projects.map((p) => ({ value: p.id as string, label: `${p.name} (${p.path})` })),
                ]}
                pick={(v) => v !== "" && set({ projectId: v })}
              />
            </li>
          ) : null}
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
        <ModelsNote connectorId={form.connectorId ?? ""} />
        {form.place === "project" && !(projects && projects.length > 0) ? (
          <NoRows load={projects ? null : load} empty={t("bs.noProjects")} />
        ) : null}
        {problem("project")}
        <ModeNotes store={store} bot={asBot} />
      </More>
      {computer ? (
        <Powers
          className="mt-4"
          title={`${t("gets.title")} · ${t("gets.computer", { computer: iso(computer.name) })}`}
          powers={computerPowers({
            mode: runs,
            project: form.place === "own" ? null : (projects?.find((p) => p.id === form.projectId)?.name ?? ""),
            company: aiCompanyOf(form.model, model?.provider ?? null, ""),
            brings: template?.package ?? null,
          })}
        />
      ) : null}
      {home ? (
        <Powers
          className="mt-4"
          title={t("gets.group", { group: iso(home.group.name) })}
          powers={groupPowers({
            everyone: everyoneRights(store, home.group.id),
            useAccess: "members",
            others: modeForOthers(store, form.runtimeMode, model),
          })}
        />
      ) : null}
      {asked && gap === "name" ? <Wrong>{t("newBot.need.name")}</Wrong> : null}
      {error ? (
        <div role="alert" className="mt-3">
          <Note>
            <b className="font-semibold">{t("newBot.notMade")}</b> <span dir="auto">{error}</span>
          </Note>
        </div>
      ) : null}
      {template ? (
        <p className="m-0 mt-3 px-1 text-meta text-muted">
          {t("newBot.templateNote", { name: iso(template.package.name) })}
        </p>
      ) : null}
    </Page>
  )
}
