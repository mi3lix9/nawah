// Settings › Server › Server settings › Words and links: what its owner adds to the words no public place takes
// (specs/safety/FILTER-AND-BLOCK.md §1). Only the owner gets here.
import type { FilterWord } from "@nawah/contracts"
import { useMemo, useState } from "react"
import { iso, t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Button, Empty, Field, IconButton, Row, useToast } from "../../ui/index.ts"
import { useLoad } from "./load.ts"
import { Lead, Page, useOffline } from "./pieces.tsx"

/** What this device last saw of each session's list: the page opens with it. */
const seen = new WeakMap<Session, ReadonlyArray<FilterWord>>()

export const WordsPage = () => {
  const session = useSession()
  const toast = useToast()
  const offline = useOffline()
  const [words, setWords] = useState(() => seen.get(session) ?? [])
  const [text, setText] = useState("")
  const [wrong, setWrong] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const change = (f: (list: ReadonlyArray<FilterWord>) => ReadonlyArray<FilterWord>) => {
    seen.set(session, f(seen.get(session) ?? []))
    setWords(seen.get(session)!)
  }
  const { state, retry } = useLoad("words", (s) => s.call("filter.list", {}).then((list) => change(() => list)))

  const add = () => {
    if (text.trim() === "" || busy) return
    setBusy(true)
    session
      .call("filter.add", { text: text.trim() })
      .then(
        (word) => {
          change((list) => [word, ...list.filter((w) => w.id !== word.id)])
          setText("")
          setWrong(null)
        },
        (e: Error) => setWrong(e.message),
      )
      .finally(() => setBusy(false))
  }
  const remove = (word: FilterWord) => {
    const back = () => change((list) => [...list, word].sort((a, b) => b.addedAt - a.addedAt))
    change((list) => list.filter((w) => w.id !== word.id))
    toast.undo(t("words.removed", { text: iso(word.text) }), {
      undo: back,
      commit: () =>
        void session.call("filter.remove", { id: word.id }).catch((e: Error) => {
          back()
          toast(e.message)
        }),
    })
  }

  const rows = useMemo(
    () =>
      words.map((w) => ({
        key: w.id,
        node: (
          <Row
            icon={w.link ? "link" : "ban"}
            label={<bdi>{w.text}</bdi>}
            end={
              <IconButton
                label={`${t("words.remove")}: ${w.text}`}
                icon="trash"
                disabled={offline}
                onClick={() => remove(w)}
              />
            }
          />
        ),
      })),
    // `remove` is new each time and reads only what is listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [words, offline],
  )

  return (
    <Page title={t("words.title")} state={state} onRetry={retry} list={rows}>
      <Lead>{t("words.lead")}</Lead>
      <Lead>{t("words.ready")}</Lead>
      <form
        className="flex flex-col gap-3 rounded-card bg-bubble p-4"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <Field
          label={t("words.field")}
          value={text}
          onChange={(v) => {
            setText(v)
            setWrong(null)
          }}
          placeholder={t("words.example")}
          hint={t("words.hint")}
          error={wrong}
          maxLength={100}
          disabled={offline}
          autoCapitalize="none"
          autoComplete="off"
        />
        <Button type="submit" variant="main" wide busy={busy} disabled={offline || text.trim() === ""} onClick={add}>
          {t("words.add")}
        </Button>
      </form>
      {words.length === 0 ? (
        <Empty icon="ban" title={t("words.none")} />
      ) : (
        <h2 className="m-0 px-3 pt-3 text-meta font-semibold text-ink-2">{t("words.yours")}</h2>
      )}
    </Page>
  )
}
