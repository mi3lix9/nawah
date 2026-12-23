// Bot settings › General › Move: which of my computers the Bot runs on, and its own folder or a project there.
import {
  isHome,
  keepsOwnFolder,
  mayMoveTo,
  moveBot,
  type MoveTarget,
  onlyChoice,
  recipeCapableConnectors,
  rulesEndedBy,
} from "@nawah/client"
import type { ConnectorId, T3ProjectId } from "@nawah/contracts"
import { useState } from "react"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, useToast } from "../../../ui/index.ts"
import { loadProjects, useLoad } from "../../agents/data.ts"
import { ComputerName, Heading, List, NoRows, Page, PageHead, type PageProps, PickRow, RadioRows } from "./parts.tsx"
import { loadRules } from "./Permissions.tsx"
import { trackSave } from "./save.ts"

export const Move = ({ bot, titleRef, done }: PageProps & { done: () => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [connectorId, setConnectorId] = useState<string>(bot.connectorId)
  const [place, setPlace] = useState<"folder" | "project">(bot.ownFolder ? "folder" : "project")
  const [projectId, setProjectId] = useState<string | null>(bot.ownFolder ? null : bot.t3ProjectId)
  const [busy, setBusy] = useState(false)
  useLoad(bot.id, loadRules)
  const computer = store.connectors.find((c) => c.id === connectorId)
  const load = useLoad(place === "project" && computer ? connectorId : null, loadProjects)
  const projects = store.projects[connectorId]
  const project = projects?.find((p) => p.id === projectId) ?? (projects ? onlyChoice(projects) : null)
  // A template's skills live in its own folder, and need a computer that can write them.
  const skilled = keepsOwnFolder(bot)
  const computers = store.connectors.filter((c) => c.id === bot.connectorId || mayMoveTo(bot, c))
  const capable = recipeCapableConnectors(store).some((c) => c.id === connectorId)

  const to: MoveTarget | null =
    !computer || (place === "project" && !project)
      ? null
      : { connectorId, t3ProjectId: place === "folder" ? null : project!.id }
  const ready = to !== null && !isHome(bot, to)
  const cleared = ready ? rulesEndedBy(bot, store.rules[bot.id] ?? [], to) : 0

  /** Back on its own computer it is where it was; elsewhere its own folder, if that computer can have one. */
  const pickComputer = (id: string) => {
    const back = id === bot.connectorId && !bot.ownFolder
    setConnectorId(id)
    setProjectId(back ? bot.t3ProjectId : null)
    setPlace(!back && recipeCapableConnectors(store).some((c) => c.id === id) ? "folder" : "project")
  }
  const move = () => {
    if (!to || busy) return
    setBusy(true)
    trackSave(
      bot.id,
      session.run((call) => moveBot(call, bot.id, to.connectorId as ConnectorId, to.t3ProjectId as T3ProjectId | null)),
    ).then(
      ({ update, removedRules }) => {
        session.update(update)
        const moved = t("bs.moved", { computer: iso(computer!.name) })
        toast(removedRules > 0 ? `${moved} ${t("bs.moveCleared", { count: removedRules })}` : moved)
        done()
      },
      (e: Error) => {
        setBusy(false)
        toast(e.message)
      },
    )
  }

  return (
    <Page
      footer={
        <>
          {/* Down here it is read before the button, however long the lists above are. */}
          {ready ? (
            <p role="status" className="w-full text-[13px]">
              {[
                t("bs.moveFiles"),
                ...(cleared > 0 ? [t("bs.moveRules", { count: cleared })] : []),
                ...(store.botStatus[bot.id]?.state === "working" ? [t("bs.moveStops")] : []),
              ].join(" ")}
            </p>
          ) : null}
          <Button variant="primary" className="max-md:h-11" disabled={!ready || busy} onClick={move}>
            {t("bs.moveIt")}
          </Button>
          <Button variant="secondary" className="max-md:h-11" onClick={done}>
            {t("common.cancel")}
          </Button>
        </>
      }
    >
      <PageHead titleRef={titleRef} title={t("bs.moveTitle")} lead={t("bs.moveLead")} />
      <h4 className="mb-2 text-sm font-semibold">{t("bs.computer")}</h4>
      {store.connectors.length === 0 ? (
        <NoRows load={null} empty={t("bs.noComputers")} />
      ) : (
        <RadioRows
          label={t("bs.computer")}
          value={connectorId}
          options={computers.map((c) => ({
            value: c.id as string,
            title: <ComputerName name={c.name} online={c.online} />,
            sub: t(c.online ? "bs.online" : "bs.offline"),
          }))}
          pick={pickComputer}
        />
      )}
      {computers.length < store.connectors.length ? (
        <p className="mt-2 px-1 text-xs text-[var(--muted)]">{t("bs.moveSkillsComputer")}</p>
      ) : null}
      {computer ? (
        <>
          <Heading>{t("bs.placeThere")}</Heading>
          <RadioRows
            label={t("bs.placeThere")}
            value={place}
            options={[
              ...(capable ? [{ value: "folder", title: t("bs.folder"), sub: t("bs.folderHint") }] : []),
              ...(skilled ? [] : [{ value: "project", title: t("bs.project"), sub: t("bs.projectHint") }]),
            ]}
            pick={(v) => setPlace(v as "folder" | "project")}
          />
          {skilled ? <p className="mt-2 px-1 text-xs text-[var(--muted)]">{t("bs.moveSkillsFolder")}</p> : null}
          {capable ? null : <p className="mt-2 px-1 text-xs text-[var(--muted)]">{t("bs.updateConnector")}</p>}
          {place === "project" ? (
            <div className="mt-2.5">
              {!projects || projects.length === 0 ? (
                <NoRows load={projects ? null : load} empty={t("bs.noProjects")} />
              ) : (
                <List>
                  <li>
                    <PickRow
                      title={t("bs.projectName")}
                      value={project?.id ?? ""}
                      {...(project ? {} : { shown: t("bs.pickProject") })}
                      options={projects.map((p) => ({ value: p.id, label: p.name }))}
                      pick={setProjectId}
                    />
                  </li>
                </List>
              )}
            </div>
          ) : null}
        </>
      ) : null}
    </Page>
  )
}
