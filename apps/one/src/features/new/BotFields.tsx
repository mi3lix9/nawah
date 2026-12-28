// What New Bot and Bot settings say about permission modes and models.
import {
  modelKey,
  modesCapped,
  noAutoProvider,
  projectDefaultMayLackAuto,
  RUNTIME_MODES,
  type Store,
} from "@nawah/client"
import type { ModelSelection, RuntimeMode } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { loadModels, useLoad } from "../agents/data.ts"
import { Hint, NoRows } from "../bot/settings/parts.tsx"

/** A form's mode or model control, as the field it sets. Unknown values fall back to Auto and the default model. */
export const runSetting = (store: Store, connectorId: string, field: "runtimeMode" | "model", value: string) =>
  field === "runtimeMode"
    ? { runtimeMode: RUNTIME_MODES.find((m) => m === value) ?? "auto" }
    : { model: store.models[connectorId]?.find((x) => modelKey(x.selection) === value)?.selection ?? null }

/** Why the Bot won't run in the mode picked. It mirrors the connector's rule: a provider without "auto" runs an Auto Bot with
 *  full access, or in a stricter mode where the server's owner allows no full access. */
export const modeNote = (store: Store, connectorId: string, mode: RuntimeMode, model: ModelSelection | null) => {
  const models = store.models[connectorId] ?? []
  const provider = noAutoProvider(
    mode,
    models.find((x) => modelKey(x.selection) === modelKey(model)),
  )
  const mayLackAuto = provider !== null || projectDefaultMayLackAuto(mode, model, models)
  if (mayLackAuto && modesCapped(store)) return t("permissions.noAutoCapped")
  return provider ? t("permissions.noAuto", { provider }) : mayLackAuto ? t("permissions.noAutoDefault") : null
}

/** Why the modes above the server's limit are missing from a picker, in the picker's own words for modes; null when
 *  every mode is there. */
export const modeLimitNote = (store: Store, words: "permissions" | "bs.mode") =>
  modesCapped(store) ? t("permissions.serverMax", { mode: t(`${words}.${store.server.rules.botMaxAccess}`) }) : null

/** Under the model picker, until the computer's models are there: without them it offers only the default. */
export const ModelsNote = ({ connectorId }: { connectorId: string }) => {
  const { store } = useSessionState()
  const known = connectorId === "" || store.models[connectorId] !== undefined
  const load = useLoad(known ? null : connectorId, loadModels)
  if (known) return null
  return load.error ? (
    <div className="mt-2">
      <NoRows load={load} empty="" />
    </div>
  ) : (
    <Hint>{t("common.loading")}</Hint>
  )
}
