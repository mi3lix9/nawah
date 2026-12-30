// Who gets a Group or a Channel: its people, found by name, and one question before it is theirs.
import { type ReactNode, useState } from "react"
import { iso, t } from "../../../i18n.ts"
import { Choice, Confirm, Empty, Row, RowGroup, SearchPill, Section } from "../../../ui/index.ts"
import { Waiting } from "./Page.tsx"

const PART = 40

export interface Heir {
  readonly id: string
  readonly name: string
  readonly face: ReactNode
}

export const HandPick = ({
  find,
  onFind,
  heirs,
  loading,
  failed,
  retry,
  more,
  nobody,
  words,
  onHand,
}: {
  find: string
  onFind: (words: string) => void
  /** Those whose name matches `find`. */
  heirs: ReadonlyArray<Heir>
  loading: boolean
  failed: boolean
  retry: () => void
  /** Fetches more of them; null: everyone is here. */
  more: (() => void) | null
  /** Shown when there is nobody to give it to. */
  nobody: ReactNode
  words: { readonly failed: string; readonly confirm: string }
  onHand: (heir: Heir) => void
}) => {
  const [shown, setShown] = useState(PART)
  const [asked, setAsked] = useState<Heir | null>(null)
  if (loading) return <Waiting failed={failed} title={words.failed} retry={retry} />
  if (heirs.length === 0 && find === "" && !more) return nobody
  return (
    <>
      <SearchPill label={t("gs.findMember")} value={find} onChange={onFind} />
      {heirs.length === 0 ? <Empty icon="search" title={t("gs.nobody")} text={t("gs.tryAnother")} /> : null}
      {heirs.length === 0 && !more ? null : (
        <Section title={t("gs.whoTakes")}>
          <Choice
            label={t("gs.whoTakes")}
            value={asked?.id ?? null}
            options={heirs.slice(0, shown).map((h) => ({ value: h.id, label: h.name, lead: h.face }))}
            onPick={(id) => setAsked(heirs.find((h) => h.id === id) ?? null)}
          />
          {heirs.length > shown || more ? (
            <RowGroup>
              <Row
                tone="accent"
                label={
                  heirs.length > shown
                    ? t("gs.showAll", { count: Math.min(PART, heirs.length - shown) })
                    : t("gs.showMore")
                }
                onClick={() => {
                  setShown(shown + PART)
                  if (heirs.length < shown + PART) more?.()
                }}
              />
            </RowGroup>
          ) : null}
        </Section>
      )}
      <Confirm
        open={asked !== null}
        onClose={() => setAsked(null)}
        title={t("gs.handTitle", { name: iso(asked?.name ?? "") })}
        text={words.confirm}
        action={t("gs.handDo")}
        danger={false}
        onConfirm={() => asked && onHand(asked)}
      />
    </>
  )
}
