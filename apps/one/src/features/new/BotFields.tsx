// Port of BotRunFields and ReplyWhenField (apps/web/src/features/bot/view.ts): for New Bot, and for Bot settings.
import { modelKey, noAutoProvider, projectDefaultMayLackAuto, RUNTIME_MODES, type Store } from "@nawah/client"
import type { ModelSelection, RuntimeMode } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { cn, Icon, type IconName, Select } from "../../ui/index.ts"

const MODE_ICONS: Record<RuntimeMode, IconName> = {
  "approval-required": "lock",
  "auto-accept-edits": "edit",
  auto: "shieldCheck",
  "full-access": "shieldOff",
}
const DEFAULT = "default"

/** A form's mode or model control, as the field it sets. Unknown values fall back to Auto and the default model. */
export const runSetting = (store: Store, connectorId: string, field: "runtimeMode" | "model", value: string) =>
  field === "runtimeMode"
    ? { runtimeMode: RUNTIME_MODES.find((m) => m === value) ?? "auto" }
    : { model: store.models[connectorId]?.find((x) => modelKey(x.selection) === value)?.selection ?? null }

/** Permissions and model. The note mirrors the connector's rule: a provider without "auto" runs an Auto Bot with
 *  full access. */
export function BotRunFields(o: {
  store: Store
  connectorId: string
  runtimeMode: RuntimeMode
  model: ModelSelection | null
  change: (field: "runtimeMode" | "model", value: string) => void
}) {
  const models = o.store.models[o.connectorId] ?? []
  const picked = models.find((x) => modelKey(x.selection) === modelKey(o.model))
  const noAuto = noAutoProvider(o.runtimeMode, picked)
  const maybeNoAuto = projectDefaultMayLackAuto(o.runtimeMode, o.model, models)
  const note = noAuto
    ? t("permissions.noAuto", { provider: noAuto })
    : maybeNoAuto
      ? t("permissions.noAutoDefault")
      : null
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5 text-sm font-medium">
        <span>{t("permissions.title")}</span>
        <div
          role="radiogroup"
          aria-label={t("permissions.title")}
          className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-2)] p-1 sm:grid-cols-4"
        >
          {RUNTIME_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={o.runtimeMode === mode}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-[13px]",
                o.runtimeMode === mode
                  ? "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-sm"
                  : "text-[var(--ink-2)] hover:bg-[var(--hover)]",
              )}
              onClick={() => o.change("runtimeMode", mode)}
            >
              <Icon name={MODE_ICONS[mode]} size={15} />
              {t(`permissions.${mode}`)}
            </button>
          ))}
        </div>
        <p className="text-xs font-normal text-[var(--muted)]">{t(`permissions.${o.runtimeMode}.hint`)}</p>
        {note ? (
          <p role="note" className="rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-xs font-normal text-[var(--ink)]">
            {note}
          </p>
        ) : null}
      </div>
      <Select
        label={t("model.title")}
        value={picked ? modelKey(picked.selection) : DEFAULT}
        options={[
          { value: DEFAULT, label: t("model.projectDefault") },
          ...models.map((x) => ({ value: modelKey(x.selection), label: `${x.label} · ${x.provider}` })),
        ]}
        onPick={(v) => o.change("model", v === DEFAULT ? "" : v)}
      />
    </div>
  )
}

/** "In Groups, reply when", for New Bot and Bot settings. */
export const ReplyWhenField = ({ value, change }: { value: string; change: (value: string) => void }) => (
  <Select
    label={t("new.replyWhen")}
    value={value}
    options={[
      { value: "mention", label: t("new.replyMention") },
      { value: "mention-or-reply", label: t("new.replyMentionOrReply") },
    ]}
    onPick={change}
  />
)
