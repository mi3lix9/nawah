// A Bot's permission mode and model, for New Bot and Bot settings. Mirrors the web's `BotRunFields`.
import type { ModelSelection, RuntimeMode, T3Model } from "@nawah/contracts"
import { t } from "../../i18n/index.ts"

export const RUNTIME_MODES: ReadonlyArray<RuntimeMode> = [
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access",
]
export const DEFAULT_RUNTIME_MODE: RuntimeMode = "auto"

/** A model's key in the picker; "" is the project's default. */
export const modelKey = (m: ModelSelection | null) => (m ? `${m.instanceId}/${m.model}` : "")

/** The connector's rule: a provider that lists modes without "auto" runs an Auto Bot with full access. */
export const noAutoNote = (mode: RuntimeMode, picked: T3Model | undefined) =>
  mode === "auto" && picked && picked.runtimeModes.length > 0 && !picked.runtimeModes.includes("auto")
    ? t("permissions.noAuto", { provider: picked.provider })
    : null
