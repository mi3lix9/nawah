// New Group: a name, a photo, and people if I want them now. It starts with one Room, `general`.
import { sameId, shownName } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { useRef, useState } from "react"
import { groupHref, navigate } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Field, Icon, press, Row, RowGroup, SearchPill, Sheet, useToast } from "../../ui/index.ts"
import { recentPeople } from "../new/recent.ts"
import { PersonAvatar } from "../shell/avatars.tsx"
import { markSkipped } from "./newGroups.ts"
import { pickPhoto } from "./pick.ts"

const FIRST_ROOM = "general"

type Photo = NonNullable<Awaited<ReturnType<typeof pickPhoto>>>

export const NewGroupSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [name, setName] = useState("")
  const [bad, setBad] = useState<string | null>(null)
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [find, setFind] = useState("")
  const [found, setFound] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [picked, setPicked] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [busy, setBusy] = useState(false)

  // From two letters, after a short pause; a late answer to an older question is dropped.
  const latest = useRef("")
  const search = (value: string) => {
    setFind(value)
    const q = value.trim()
    latest.current = q
    if (q.length < 2) return setFound([])
    setTimeout(() => {
      if (latest.current !== q) return
      session.call("people.search", { query: q, limit: 20 }).then(
        (people) => latest.current === q && setFound(people),
        (e: Error) => toast(e.message),
      )
    }, 150)
  }

  const isPicked = (p: PersonWithStatus) => picked.some((x) => x.person.id === p.person.id)
  const q = find.trim()
  const people = (q.length >= 2 ? found : [...picked, ...recentPeople(store, 20).filter((p) => !isPicked(p))]).filter(
    (p) => !sameId(p.person.id, store.me?.person.id),
  )

  const create = async () => {
    if (busy) return
    if (name.trim() === "") return setBad(t("gs.groupNameBad"))
    setBusy(true)
    try {
      const { group, skipped } = await session.call("groups.create", {
        name: name.trim(),
        firstRoomName: FIRST_ROOM,
        memberIds: picked.map((p) => p.person.id),
      })
      // The Group says who can only join with a link, above its first message.
      markSkipped(group.id, skipped.length)
      if (photo) {
        // The Group is there whatever becomes of its photo.
        await session.call("groups.setPhoto", { groupId: group.id, photo }).catch(() => toast(t("gs.photoLater")))
      }
      onClose()
      void navigate(groupHref(group.id))
    } catch (e) {
      setBad((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("gs.newGroup")}
      title={t("gs.newGroup")}
      className="md:max-w-115"
      foot={
        <Button variant="main" wide busy={busy} onClick={() => void create()}>
          {picked.length === 0 ? t("gs.create") : t("gs.createWith", { count: picked.length })}
        </Button>
      }
    >
      <form
        className="flex flex-col gap-3 px-3 pb-2"
        onSubmit={(e) => {
          e.preventDefault()
          void create()
        }}
      >
        <div className="flex items-start gap-4">
          <button
            type="button"
            aria-label={t("gs.addPhoto")}
            className={cn("relative mt-1 block shrink-0 rounded-card", press)}
            onClick={() =>
              void pickPhoto().then(
                (p) => p && setPhoto(p),
                (e: Error) => toast(e.message),
              )
            }
          >
            {photo ? (
              <img
                src={`data:${photo.contentType};base64,${photo.data}`}
                alt=""
                className="h-16 w-16 rounded-card object-cover"
              />
            ) : (
              <span className="flex h-16 w-16 items-center justify-center rounded-card bg-field text-ink-2">
                <Icon name="users" size={26} />
              </span>
            )}
            <span
              aria-hidden="true"
              className="absolute -end-1 -bottom-1 flex h-7 w-7 items-center justify-center rounded-pill border-2 border-bg bg-accent text-accent-ink"
            >
              <Icon name="camera" size={15} />
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <Field
              label={t("gs.groupName")}
              placeholder={t("gs.groupNameHint")}
              maxLength={80}
              // The search under it is a second field, so the form doesn't send itself.
              onKeyDown={(e) => {
                if (e.key !== "Enter") return
                e.preventDefault()
                void create()
              }}
              autoFocus
              value={name}
              error={bad}
              onChange={(v) => {
                setBad(null)
                setName(v)
              }}
            />
          </div>
        </div>
        <h3 className="m-0 px-1 text-meta font-semibold text-muted">{t("gs.addPeopleLater")}</h3>
        <SearchPill label={t("gs.findPeople")} value={find} onChange={search} />
        {people.length > 0 ? (
          <RowGroup label={t("gs.people")} className="bg-field">
            {people.map((p) => (
              <Row
                key={p.person.id}
                lead={<PersonAvatar person={p.person} size={40} />}
                label={<bdi>{shownName(p.person)}</bdi>}
                sub={<bdi dir="ltr">@{p.person.handle}</bdi>}
                check={isPicked(p)}
                onToggle={(on) => setPicked(on ? [...picked, p] : picked.filter((x) => x.person.id !== p.person.id))}
              />
            ))}
          </RowGroup>
        ) : (
          <p role="status" className="m-0 px-3 py-4 text-center text-sub text-muted">
            {t(q.length >= 2 ? "gs.nobodyYet" : "gs.noPeople")}
          </p>
        )}
      </form>
    </Sheet>
  )
}
