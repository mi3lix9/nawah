// Port of BotSettingsDialog (apps/web/src/features/bot/view.ts) and ChatModeField (chat.ts), the body of sheet
// `BotSettings` (SheetHost frames it): the name, how it replies and runs, guest mode, what it may always do, Delete.
// The body scrolls; Cancel / Save stay in a footer at the bottom.
import type { ChatMode, GuestAccess, ModelSelection, ReplyIn, RuntimeMode } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { openSheet, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, useToast } from "../../ui/index.ts"
import { PhotoError, PhotoMenu } from "../group/PhotoMenu.tsx"
import { BotRunFields, ReplyWhenField, runSetting } from "../new/BotFields.tsx"
import { loadMePage } from "../settings/data.ts"
import { photoKey, pickPhoto, putPhoto } from "../settings/photo.ts"
import { BotAvatar } from "../shell/avatars.tsx"
import { AutomationsTab } from "../agents/AutomationsTab.tsx"
import { NotesTab } from "../agents/NotesTab.tsx"
import { TeamTab } from "../agents/TeamTab.tsx"
import { AccessTab, ActivityTab, type BotTab, BotTabs, RecipeTab } from "./access.tsx"

/** A tiny drawing of each mode: a list of threads, or one run of bubbles. */
const Illustration = ({ mode }: { mode: ChatMode }) => (
  <span
    aria-hidden="true"
    className="flex h-14 w-full flex-col justify-center gap-1 rounded-md bg-[var(--surface-2)] px-2.5"
  >
    {mode === "threads" ? (
      [0, 1, 2].map((i) => (
        <span key={i} className="flex items-center gap-1.5">
          <span
            className={cn("h-2 w-2 shrink-0 rounded-full", i === 0 ? "bg-[var(--accent)]" : "bg-[var(--rule-strong)]")}
          />
          <span className="h-1.5 rounded-full bg-[var(--rule-strong)]" style={{ width: `${[70, 52, 62][i]}%` }} />
        </span>
      ))
    ) : (
      <>
        <span className="ms-auto h-2.5 w-[45%] rounded-full bg-[var(--accent)] opacity-70" />
        <span className="h-2.5 w-[60%] rounded-full bg-[var(--rule-strong)]" />
        <span className="ms-auto h-2.5 w-[35%] rounded-full bg-[var(--accent)] opacity-70" />
      </>
    )}
  </span>
)

/** Threads or One chat, as two cards with a drawing and a line each. */
export const ChatModeField = ({ value, change }: { value: ChatMode; change: (mode: ChatMode) => void }) => {
  const card = (mode: ChatMode, label: string, hint: string) => (
    <button
      key={mode}
      type="button"
      role="radio"
      aria-checked={value === mode}
      data-mode={mode}
      className={cn(
        "flex flex-col gap-2 rounded-lg border p-2.5 text-start transition",
        value === mode
          ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
          : "border-[var(--rule)] hover:bg-[var(--hover)]",
      )}
      onClick={() => change(mode)}
    >
      <Illustration mode={mode} />
      <span className="flex items-center gap-2">
        <span
          className={cn(
            "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
            value === mode ? "border-[var(--accent)]" : "border-[var(--rule-strong)]",
          )}
        >
          {value === mode ? <span className="h-2 w-2 rounded-full bg-[var(--accent)]" /> : null}
        </span>
        <span className="text-sm font-semibold">{label}</span>
      </span>
      <span className="text-xs font-normal text-[var(--muted)]">{hint}</span>
    </button>
  )
  return (
    <div className="flex flex-col gap-1.5 text-sm font-medium">
      <span id="chat-mode-label">{t("botChat.mode")}</span>
      <div role="radiogroup" aria-labelledby="chat-mode-label" className="grid grid-cols-2 gap-2">
        {card("threads", t("botChat.threads"), t("botChat.threadsHint"))}
        {card("single", t("botChat.single"), t("botChat.singleHint"))}
      </div>
      <p className="text-xs font-normal text-[var(--muted)]">{t("botChat.switchNote")}</p>
    </div>
  )
}

const fieldClass =
  "h-9 w-full rounded-md border border-[var(--rule)] bg-transparent px-3 text-sm font-normal shadow-xs outline-none focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)]"

interface Form {
  readonly displayName: string
  readonly replyIn: ReplyIn
  readonly chatMode: ChatMode
  readonly guestAccess: GuestAccess
  readonly runtimeMode: RuntimeMode
  readonly model: ModelSelection | null
}

const Body = ({ botId }: { botId: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const bot = store.bots.find((b) => b.bot.id === botId)?.bot
  const [form, setForm] = useState<Form | null>(() =>
    bot
      ? {
          displayName: bot.displayName,
          replyIn: bot.replyIn,
          chatMode: bot.chatMode,
          guestAccess: bot.guestAccess,
          runtimeMode: bot.runtimeMode,
          model: bot.model,
        }
      : null,
  )
  const [photoError, setPhotoError] = useState<string | null>(null)
  const connectorId = bot?.connectorId ?? ""
  // What it may always do, and the models its computer offers.
  useEffect(() => {
    session
      .call("approvals.rules", { botId: botId as never })
      .then((rules) => session.update((s) => ({ ...s, rules: { ...s.rules, [botId]: rules } })))
      .catch((e: Error) => toast(e.message))
    if (connectorId && !session.getState().store.models[connectorId])
      session
        .call("connectors.models", { connectorId: connectorId as never })
        .then((models) => session.update((s) => ({ ...s, models: { ...s.models, [connectorId]: models } })))
        .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, botId, connectorId])
  if (!bot || !form) return null
  const rules = store.rules[botId] ?? []
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f))
  // The photo saves at once (web `SetAccountPhoto` with a botId), apart from Save.
  const setPhoto = (photo: { readonly contentType: "image/jpeg"; readonly data: string } | null) =>
    session.call("bots.setPhoto", { botId: botId as never, photo: photo as never }).then(
      (next) => {
        if (photo) putPhoto(photoKey(next), `data:image/jpeg;base64,${photo.data}`)
        session.update((s) => ({ ...s, bots: s.bots.map((b) => (b.bot.id === botId ? { ...b, bot: next } : b)) }))
      },
      (e: Error) => setPhotoError(e.message),
    )
  const pick = async () => {
    setPhotoError(null)
    const r = await pickPhoto().catch(() => ({ problem: "notImage" as const }))
    if (!r) return
    if ("problem" in r) setPhotoError(t(r.problem === "notImage" ? "wallpaperNotImage" : "wallpaperTooBig"))
    else await setPhoto({ contentType: "image/jpeg", data: r.data })
  }
  const key = photoKey(bot)
  const save = () => {
    if (form.displayName.trim() === "") return
    // Guest mode lives on the Access tab, which saves it at once: send what the Bot has now.
    const { guestAccess: _g, ...general } = form
    session.call("bots.update", { botId: botId as never, ...general, displayName: form.displayName.trim() }).then(
      () => {
        openSheet(null)
        toast(t("botSettings.saved"))
        void loadMePage(session).catch(() => {})
      },
      (e: Error) => toast(e.message),
    )
  }
  return (
    <form
      aria-label={t("title.botSettings")}
      className="flex flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="flex flex-col gap-5 p-5">
        <div className="flex items-center gap-4">
          <PhotoMenu
            avatar={<BotAvatar bot={bot} size={72} alt={t("groupPhoto", { name: bot.displayName })} />}
            pick={() => void pick()}
            view={key ? () => openSheet({ _tag: "PhotoView", key, name: bot.displayName }) : null}
            remove={
              key
                ? () => {
                    setPhotoError(null)
                    void setPhoto(null)
                  }
                : null
            }
          />
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">
            {t("new.name")}
            <input
              maxLength={60}
              dir="auto"
              className={fieldClass}
              value={form.displayName}
              onChange={(e) => set({ displayName: e.currentTarget.value })}
            />
          </label>
        </div>
        <PhotoError reason={photoError} />
        <ReplyWhenField value={form.replyIn} change={(v) => set({ replyIn: v as ReplyIn })} />
        <ChatModeField value={form.chatMode} change={(chatMode) => set({ chatMode })} />
        <BotRunFields
          store={store}
          connectorId={connectorId}
          runtimeMode={form.runtimeMode}
          model={form.model}
          change={(field, value) => set(runSetting(store, connectorId, field, value))}
        />
        <section aria-label={t("approval.alwaysAllowed")}>
          <h3 className="mb-1 text-sm font-semibold">{t("approval.alwaysAllowed")}</h3>
          <p className="mb-2 text-xs text-[var(--muted)]">{t("botSettings.alwaysHint")}</p>
          {rules.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">{t("botSettings.nothing")}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-[var(--rule)]">
              {rules.map((r) => (
                <li key={r.id} className="flex items-center gap-2 py-2">
                  <span className="rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-xs">{r.tool}</span>
                  {r.pattern ? (
                    <code dir="ltr" className="min-w-0 flex-1 truncate text-start font-mono text-xs">
                      {r.pattern}
                    </code>
                  ) : (
                    <span className="min-w-0 flex-1 text-xs text-[var(--muted)]">{t("botSettings.any")}</span>
                  )}
                  <Button
                    variant="danger"
                    className="h-7 px-2 text-xs"
                    aria-label={t("botSettings.removeRule", { tool: r.tool, pattern: r.pattern ?? "" }).trim()}
                    onClick={() =>
                      session
                        .call("approvals.removeRule", { ruleId: r.id as never })
                        .then(() => session.call("approvals.rules", { botId: botId as never }))
                        .then(
                          (next) => session.update((s) => ({ ...s, rules: { ...s.rules, [botId]: next } })),
                          (e: Error) => toast(e.message),
                        )
                    }
                  >
                    {t("common.remove")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="border-t border-[var(--rule)] pt-4">
          <Button
            variant="danger"
            onClick={() =>
              session.call("bots.delete", { botId: botId as never }).then(
                () => {
                  openSheet(null)
                  toast(t("botSettings.deleted"))
                  void loadMePage(session).catch(() => {})
                },
                (e: Error) => toast(e.message),
              )
            }
          >
            <Icon name="trash" size={15} />
            {t("botSettings.delete")}
          </Button>
        </div>
      </div>
      <footer className="sticky bottom-0 z-10 flex justify-end gap-2 border-t border-[var(--rule)] bg-[var(--bg)] px-5 py-3 max-md:pb-[max(12px,env(safe-area-inset-bottom))]">
        <Button variant="secondary" onClick={() => openSheet(null)}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" type="submit" disabled={form.displayName.trim() === ""}>
          {t("common.save")}
        </Button>
      </footer>
    </form>
  )
}

/** Bot settings' tabs around General (`Body`): Recipe, Access, Activity. */
const Tabbed = ({ botId, initial }: { botId: string; initial: BotTab | undefined }) => {
  const { store } = useSessionState()
  const [tab, setTab] = useState<BotTab>(initial ?? "general")
  const bot = store.bots.find((b) => b.bot.id === botId)?.bot
  const close = () => openSheet(null)
  return (
    <div className="flex flex-col">
      <BotTabs botId={botId} value={tab} change={setTab} />
      {tab === "general" || !bot ? (
        <Body botId={botId} />
      ) : tab === "recipe" ? (
        <RecipeTab bot={bot} close={close} />
      ) : tab === "access" ? (
        <AccessTab bot={bot} close={close} />
      ) : tab === "automations" ? (
        <AutomationsTab bot={bot} />
      ) : tab === "team" ? (
        <TeamTab bot={bot} />
      ) : tab === "notes" ? (
        <NotesTab bot={bot} />
      ) : (
        <ActivityTab bot={bot} close={close} />
      )}
    </div>
  )
}

/** Sheet `BotSettings`'s body; it reads `ui.sheet`. */
export const BotSettingsSheet = () => {
  const s = useUi((u) => u.sheet)
  return s?._tag === "BotSettings" ? <Tabbed key={s.botId} botId={s.botId} initial={s.tab} /> : null
}
