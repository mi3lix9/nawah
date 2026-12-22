// Port of apps/web/src/features/new/view.ts (+ its update and commands in apps/web/src/app): New Chat, Group or
// Bot, a popup over the current page (a native sheet on Android/iOS). Open while ui.newOpen; its tab is ui.newKind.
import {
  botFormError,
  botHandleInput,
  can,
  homeGroup,
  isBotHandle,
  isRoomName,
  presenceOf,
  roomNameInput,
  type Store,
  shownName,
} from "@nawah/client"
import type { BotTemplate, ChatMode, ModelSelection, PersonWithStatus, ReplyIn, RuntimeMode } from "@nawah/contracts"
import { useEffect, useRef, useState } from "react"
import { conversationHref, groupHref, navigate, settingsHref } from "../../app/nav.ts"
import { openSheet, setUi, type Sheet as SheetOf, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Avatar,
  Button,
  cn,
  Icon,
  IconButton,
  type IconName,
  SearchField,
  Select,
  Sheet,
  useToast,
} from "../../ui/index.ts"
import { loadMePage } from "../settings/data.ts"
import { BotRunFields, ReplyWhenField, runSetting } from "./BotFields.tsx"
import { TemplateChip, TemplatePicker } from "../bot/access.tsx"
import { RecipeFields } from "../bot/RecipeFields.tsx"

type Kind = "chat" | "group" | "bot"

const field =
  "h-10 w-full rounded-md border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

const tabs: ReadonlyArray<Kind> = ["chat", "group", "bot"]
const TAB_WORDS = { chat: "home.chat", group: "title.group", bot: "who.bot" } as const
const TITLES = { chat: "newChat", group: "newGroup", bot: "newBot" } as const

/** The people I chatted with last, newest first: suggestions before anything is typed. */
export const recentPeople = (store: Store, max = 5): ReadonlyArray<PersonWithStatus> =>
  store.home
    .flatMap((r) =>
      r.type === "conversation" && r.conversation.kind === "chat" && r.members.people[0]
        ? [{ p: r.members.people[0], at: r.lastMessage?.createdAt ?? 0 }]
        : [],
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, max)
    .map((x) => x.p)

interface BotForm {
  /** The template it started from; "" while the picker shows. */
  readonly template: BotTemplate["id"] | ""
  readonly chatMode: ChatMode
  readonly soul: string
  readonly instructions: string
  readonly connectorId: string
  readonly projectId: string
  readonly handle: string
  readonly displayName: string
  readonly replyIn: ReplyIn
  readonly runtimeMode: RuntimeMode
  readonly model: ModelSelection | null
}
const emptyBot: BotForm = {
  template: "",
  chatMode: "threads",
  soul: "",
  instructions: "",
  connectorId: "",
  projectId: "",
  handle: "",
  displayName: "",
  replyIn: "mention",
  runtimeMode: "auto",
  model: null,
}

/** What the server lets me start: a workspace has no New Group, and its owner may keep Bots to admins or off. */
const mayMake = (store: Store, kind: Kind) =>
  kind === "chat" || (kind === "group" ? store.myServer.canCreateGroups : store.myServer.canCreateBots)

export const NewDialog = () => {
  const { store } = useSessionState()
  const picked = useUi((u) => u.newKind)
  const kind = mayMake(store, picked) ? picked : "chat"
  const close = () => setUi({ newOpen: false })
  return (
    <Sheet label={t(TITLES[kind])} open onCancel={close}>
      <NewBody kind={kind} close={close} />
    </Sheet>
  )
}

const NewBody = ({ kind, close }: { kind: Kind; close: () => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [picked, setPicked] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [groupName, setGroupName] = useState("")
  const [roomName, setRoomName] = useState("general")
  const [bot, setBot] = useState<BotForm>(emptyBot)
  const [recipeOpen, setRecipeOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const failed = (e: Error) => {
    setBusy(false)
    toast(e.message)
  }

  // Each computer's projects and models, once, into the store.
  const loadConnector = (connectorId: string) => {
    if (!store.projects[connectorId])
      session
        .call("connectors.projects", { connectorId: connectorId as never })
        .then((projects) => session.update((s) => ({ ...s, projects: { ...s.projects, [connectorId]: projects } })))
        .catch(failed)
    if (!store.models[connectorId])
      session
        .call("connectors.models", { connectorId: connectorId as never })
        .then((models) => session.update((s) => ({ ...s, models: { ...s.models, [connectorId]: models } })))
        .catch(failed)
  }

  // Opening it loads my computers and Bots (the web's LoadMePage); the first computer is picked.
  useEffect(() => {
    Promise.all([session.call("connectors.list", {}), session.call("bots.list", {})]).then(([connectors, bots]) => {
      session.update((s) => ({
        ...s,
        connectors,
        bots,
        botStatus: { ...s.botStatus, ...Object.fromEntries(bots.map((x) => [x.bot.id, x.status])) },
      }))
      const connectorId = connectors[0]?.id
      if (connectorId) {
        setBot((b) => (b.connectorId ? b : { ...b, connectorId }))
        loadConnector(connectorId)
      }
    }, failed)
    // Once per opening.
  }, [])

  // People search: 2+ characters, after a short pause; a late answer to an older query is dropped.
  const latest = useRef("")
  const changeQuery = (value: string) => {
    setQuery(value)
    const q = value.trim()
    latest.current = q
    if (q.length < 2) return setResults([])
    setTimeout(() => {
      if (latest.current !== q) return
      session
        .call("people.search", { query: q, limit: 20 })
        .then((people) => latest.current === q && setResults(people))
        .catch(failed)
    }, 150)
  }

  const changeKind = (k: Kind) => {
    setUi({ newKind: k })
    setPicked([])
  }

  const togglePick = (p: PersonWithStatus) => {
    if (kind === "chat") {
      session
        .call("chats.open", { personId: p.person.id })
        .then((c) => {
          close()
          void navigate(conversationHref(c.id))
        })
        .catch(failed)
      return
    }
    setPicked((list) =>
      list.some((x) => x.person.id === p.person.id) ? list.filter((x) => x.person.id !== p.person.id) : [...list, p],
    )
  }

  const submitGroup = (e: { preventDefault: () => void }) => {
    e.preventDefault()
    const name = groupName.trim()
    if (name === "" || busy) return
    setBusy(true)
    session
      .call("groups.create", {
        name,
        firstRoomName: isRoomName(roomName) ? roomName.trim() : "general",
        memberIds: picked.map((p) => p.person.id),
      })
      .then((r) => {
        close()
        void navigate(groupHref(r.group.id))
        // People whose "Groups" rule keeps me out: offer the invite link instead.
        if (r.skipped.length > 0)
          toast(t("group.skipped", { count: r.skipped.length }), {
            label: t("group.inviteLink"),
            onClick: () => openSheet({ _tag: "AddMembers", groupId: r.group.id }),
          })
      })
      .catch(failed)
  }

  const changeBot = (f: keyof BotForm, value: string) => {
    const v = f === "handle" ? botHandleInput(value) : value
    setBot((b) =>
      f === "replyIn"
        ? { ...b, replyIn: v === "mention-or-reply" ? "mention-or-reply" : "mention" }
        : f === "runtimeMode" || f === "model"
          ? { ...b, ...runSetting(store, b.connectorId, f, v) }
          : { ...b, [f]: v, ...(f === "connectorId" ? { projectId: "", model: null } : {}) },
    )
    if (f === "connectorId" && v !== "") loadConnector(v)
  }

  const submitBot = (e: { preventDefault: () => void }) => {
    e.preventDefault()
    if (busy) return
    const projectId = bot.projectId || store.projects[bot.connectorId]?.[0]?.id || ""
    if (!bot.connectorId || !projectId || !isBotHandle(bot.handle) || bot.displayName.trim() === "")
      return void toast(botFormError())
    setBusy(true)
    session
      .call("bots.create", {
        connectorId: bot.connectorId as never,
        t3ProjectId: projectId as never,
        handle: bot.handle,
        displayName: bot.displayName.trim(),
        replyIn: bot.replyIn,
        chatMode: bot.chatMode,
        soul: bot.soul,
        instructions: bot.instructions,
        runtimeMode: bot.runtimeMode,
        model: bot.model,
      })
      .then((b) => session.call("bots.openChat", { botId: b.id }))
      .then((c) => {
        close()
        void loadMePage(session).catch(() => {})
        void navigate(conversationHref(c.id))
      })
      .catch(failed)
  }

  const typing = query.trim() !== ""
  const people = typing ? results : recentPeople(store)
  const peoplePicker = (
    <div className="flex flex-col gap-3">
      {picked.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {picked.map((p) => (
            <button
              key={p.person.id}
              type="button"
              aria-label={t("new.removeNamed", { name: shownName(p.person) })}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-soft)] py-1 ps-1 pe-2 text-sm"
              onClick={() => togglePick(p)}
            >
              <Avatar name={p.person.displayName} color={p.person.avatarColor} size={22} />
              <span dir="auto">{shownName(p.person)}</span>
              <Icon name="close" size={12} />
            </button>
          ))}
        </div>
      ) : null}
      <SearchField
        label={t("new.searchPeople")}
        placeholder={t("new.searchPlaceholder")}
        value={query}
        onChange={changeQuery}
        className="h-10"
      />
      {!typing && people.length > 0 ? (
        <h3 className="-mb-2 px-2 text-xs font-medium text-[var(--muted)]">{t("recentPeople")}</h3>
      ) : null}
      {!typing && people.length === 0 ? null : (
        <ul aria-label={typing ? t("new.people") : t("recentPeople")} className="flex flex-col">
          {people.map((p) => {
            const on = picked.some((x) => x.person.id === p.person.id)
            return (
              <li key={p.person.id}>
                <button
                  type="button"
                  aria-pressed={kind === "group" ? on : undefined}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-md px-2 py-2 text-start hover:bg-[var(--hover)]",
                    on && "bg-[var(--selected)]",
                  )}
                  onClick={() => togglePick(p)}
                >
                  <Avatar
                    name={p.person.displayName}
                    color={p.person.avatarColor}
                    size={36}
                    dot={presenceOf(store, p)}
                  />
                  <span className="flex-1">
                    <span dir="auto" className="font-medium">
                      {shownName(p.person)}
                    </span>
                    <span dir="ltr" className="ms-2 text-sm text-[var(--muted)]">
                      @{p.person.handle}
                    </span>
                  </span>
                  {on ? <Icon name="check" size={16} /> : null}
                </button>
              </li>
            )
          })}
          {query.trim().length >= 2 && results.length === 0 ? (
            <li className="px-2 py-3 text-sm text-[var(--muted)]">{t("new.noOne")}</li>
          ) : null}
        </ul>
      )}
    </div>
  )

  const kinds = tabs.filter((k) => mayMake(store, k))
  const home = homeGroup(store)
  // Above the people: a room or an invite in a workspace, and Channels while the server has them.
  const starts: ReadonlyArray<{ readonly sheet: SheetOf; readonly label: string; readonly icon: IconName }> = [
    ...(home && can(home.myPermissions, "ManageRooms")
      ? [{ sheet: { _tag: "AddRoom", groupId: home.group.id }, label: t("newRoom"), icon: "hash" } as const]
      : []),
    ...(home && can(home.myPermissions, "CreateInvites")
      ? [{ sheet: { _tag: "AddMembers", groupId: home.group.id }, label: t("group.invite"), icon: "userPlus" } as const]
      : []),
    ...(store.server.rules.channels
      ? ([
          { sheet: { _tag: "NewChannel" }, label: t("channel.new"), icon: "megaphone" },
          { sheet: { _tag: "FindChannel" }, label: t("channel.find"), icon: "search" },
        ] as const)
      : []),
  ]
  const projects = store.projects[bot.connectorId] ?? []
  return (
    <div className="flex flex-col gap-4 p-5">
      <header className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{t(TITLES[kind])}</h2>
        <IconButton label={t("common.close")} icon="close" onClick={close} />
      </header>
      {kinds.length > 1 ? (
        <div role="tablist" aria-label={t("new.what")} className="flex gap-1 rounded-lg bg-[var(--surface-2)] p-1">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={kind === k}
              className={cn(
                "flex-1 rounded-md py-1.5 text-sm",
                kind === k ? "bg-[var(--bg)] font-semibold shadow-sm" : "text-[var(--ink-2)]",
              )}
              onClick={() => changeKind(k)}
            >
              {t(TAB_WORDS[k])}
            </button>
          ))}
        </div>
      ) : null}
      {kind === "chat" ? (
        <div role="tabpanel">
          {starts.length > 0 ? (
            <div className={cn("mb-3 grid gap-2", starts.length > 1 && "grid-cols-2")}>
              {starts.map(({ sheet, label, icon }) => (
                <button
                  key={sheet._tag}
                  type="button"
                  data-new-channel={sheet._tag}
                  className="flex h-10 items-center justify-center gap-2 rounded-lg border border-[var(--rule)] text-sm font-medium hover:bg-[var(--hover)]"
                  onClick={() => {
                    close()
                    openSheet(sheet)
                  }}
                >
                  <Icon name={icon} size={16} />
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          <p className="mb-3 text-sm text-[var(--muted)]">{t("new.chatHint")}</p>
          {peoplePicker}
        </div>
      ) : kind === "group" ? (
        <form role="tabpanel" className="flex flex-col gap-3" onSubmit={submitGroup}>
          <p className="text-sm text-[var(--muted)]">{t("groupAbout")}</p>
          <input
            aria-label={t("new.groupName")}
            placeholder={t("new.groupName")}
            maxLength={80}
            dir="auto"
            className={field}
            value={groupName}
            onChange={(e) => setGroupName(e.currentTarget.value)}
          />
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("new.firstRoom")}
            <input
              aria-label={t("new.firstRoom")}
              placeholder="general"
              maxLength={40}
              className={field}
              value={roomName}
              onChange={(e) => setRoomName(roomNameInput(e.currentTarget.value))}
            />
          </label>
          <p className="text-sm font-medium">{t("peopleOptional")}</p>
          {peoplePicker}
          <Button variant="primary" type="submit" disabled={groupName.trim() === "" || busy}>
            {t("new.createGroup")}
          </Button>
        </form>
      ) : bot.template === "" ? (
        <TemplatePicker
          pick={(tpl) =>
            setBot((b) => ({
              ...b,
              template: tpl.id,
              soul: tpl.soul,
              instructions: tpl.instructions,
              runtimeMode: tpl.runtimeMode,
              chatMode: tpl.chatMode,
            }))
          }
        />
      ) : (
        <form role="tabpanel" className="flex flex-col gap-3" onSubmit={submitBot}>
          <TemplateChip template={bot.template} change={() => setBot((b) => ({ ...b, template: "" }))} />
          <p className="text-sm text-[var(--muted)]">{t("new.botHint")}</p>
          {store.connectors.length === 0 ? (
            <p className="rounded-lg bg-[var(--warn-soft)] p-3 text-sm">
              {t("new.connectFirst")}
              <button
                type="button"
                className="font-semibold underline"
                onClick={() => {
                  close()
                  void navigate(settingsHref("computers"))
                }}
              >
                {t("new.meComputers")}
              </button>
              .
            </p>
          ) : null}
          <Select
            label={t("new.computer")}
            value={bot.connectorId}
            options={store.connectors.map((c) => ({ value: c.id, label: c.name }))}
            onPick={(v) => changeBot("connectorId", v)}
          />
          <Select
            label={t("new.project")}
            value={bot.projectId}
            options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.path})` }))}
            onPick={(v) => changeBot("projectId", v)}
          />
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("new.name")}
            <input
              placeholder="Atlas"
              maxLength={60}
              className={field}
              value={bot.displayName}
              onChange={(e) => changeBot("displayName", e.currentTarget.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("auth.handle")}
            <input
              placeholder="atlas"
              maxLength={30}
              className={field}
              value={bot.handle}
              onChange={(e) => changeBot("handle", e.currentTarget.value)}
            />
          </label>
          <ReplyWhenField value={bot.replyIn} change={(v) => changeBot("replyIn", v)} />
          <BotRunFields
            store={store}
            connectorId={bot.connectorId}
            runtimeMode={bot.runtimeMode}
            model={bot.model}
            change={(f, v) => changeBot(f, v)}
          />
          <div className="rounded-lg border border-[var(--rule)]">
            <button
              type="button"
              aria-expanded={recipeOpen}
              className="flex w-full items-center gap-2 px-3 py-2 text-start text-sm font-medium"
              onClick={() => setRecipeOpen((o) => !o)}
            >
              <span className="flex-1">{t("bs.instructions")}</span>
              <span className={cn("flex text-[var(--muted)] transition-transform", recipeOpen && "rotate-180")}>
                <Icon name="chevronDown" size={15} />
              </span>
            </button>
            {recipeOpen ? (
              <div className="border-t border-[var(--rule)] p-3">
                <RecipeFields
                  soul={bot.soul}
                  instructions={bot.instructions}
                  change={(f, v) => setBot((b) => ({ ...b, [f]: v }))}
                />
              </div>
            ) : null}
          </div>
          <Button variant="primary" type="submit" disabled={store.connectors.length === 0 || busy}>
            {t("new.createBot")}
          </Button>
        </form>
      )}
    </div>
  )
}
