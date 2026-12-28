// `/stories`: my Stories that ended, and those on my profile.
import type { Story } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { navigate, settingsHref } from "../../app/nav.ts"
import { useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Empty, Failed, IconButton, Note, Segmented, Skeleton } from "../../ui/index.ts"
import { PanePage } from "../profile/PanePage.tsx"
import { StoryGrid } from "./StoryGrid.tsx"

const PAGE = 60
type Which = "archive" | "profile"

export const PastStoriesPage = () => {
  const session = useSession()
  const { store, connection, chats } = useSessionState()
  const offline = connection === "offline"
  const [which, setWhich] = useState<Which>("archive")
  const [loaded, setList] = useState<ReadonlyArray<Story> | null | "failed">(null)
  const [more, setMore] = useState(false)
  const [tries, setTries] = useState(0)
  const me = store.me?.person.id
  /** Without knowing who I am there is nothing to ask for. */
  const list = !me && chats === "failed" ? "failed" : loaded
  /** What I keep or delete while looking at one shows here after. */
  const looking = useUi((u) => u.storyViewer !== null)
  const load = (offset: number) =>
    which === "archive"
      ? session.call("stories.archive", { offset, limit: PAGE })
      : session.call("stories.profile", { owner: { _tag: "person", personId: me as never }, offset, limit: PAGE })
  useEffect(() => {
    setList(null)
  }, [which, tries])
  useEffect(() => {
    if (!me || looking) return
    let live = true
    load(0).then(
      (page) => {
        if (!live) return
        setList(page)
        setMore(page.length >= PAGE)
      },
      () => live && setList("failed"),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, me, which, tries, looking])
  return (
    <PanePage
      title={t("sto.past")}
      end={
        <IconButton
          label={t("sto.settings")}
          icon="gear"
          className="text-ink"
          onClick={() => void navigate(settingsHref("stories"))}
        />
      }
    >
      {offline ? <Note>{t("sto.offline")}</Note> : null}
      <Segmented
        label={t("sto.past")}
        value={which}
        onPick={setWhich}
        options={[
          { value: "archive", label: t("sto.archive") },
          { value: "profile", label: t("sto.profile") },
        ]}
      />
      <p className="m-0 px-3 py-1 text-sub text-ink-2">
        {t(which === "archive" ? "sto.archiveLead" : "sto.profileLead")}
      </p>
      {list === null ? (
        <div role="status" aria-label={t("common.loading")} className="grid grid-cols-3 gap-1 md:grid-cols-4">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="aspect-3/4 rounded-control" />
          ))}
        </div>
      ) : list === "failed" ? (
        <Failed title={t("sto.pastFailed")} onRetry={() => (me ? setTries((n) => n + 1) : session.reload())} />
      ) : list.length === 0 ? (
        <Empty icon="clock" title={t(which === "archive" ? "sto.archiveNone" : "sto.profileNone")} />
      ) : (
        <>
          <StoryGrid stories={list as ReadonlyArray<Story>} ownerKey={me ?? ""} label={t("sto.past")} />
          {more ? (
            <Button
              className="self-center"
              onClick={() =>
                void load(list.length).then(
                  (page) => {
                    setList([...(list as ReadonlyArray<Story>), ...page])
                    setMore(page.length >= PAGE)
                  },
                  () => {},
                )
              }
            >
              {t("ch.moreSubs")}
            </Button>
          ) : null}
        </>
      )}
    </PanePage>
  )
}
