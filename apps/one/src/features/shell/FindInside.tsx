// The search inside one chat, on the search's own page: which chat (a press looks in every chat instead), and what is
// looked for there: messages, or only photos, files or links. Enter goes to the newest one.
import { directory, messageLine, rowTime, whoOf } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { useEffect } from "react"
import { useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Chip, Empty, Failed, KeepLive, Note, SkeletonRows } from "../../ui/index.ts"
import { snippet } from "../conversation/hits.ts"
import { jumpToMessage } from "../conversation/jump.ts"
import { useMediaUrl } from "../conversation/message/useMediaUrl.ts"
import { WhoAvatar } from "./avatars.tsx"
import { type Inside, INSIDE_KINDS, placeOf } from "./find.ts"
import { Hits, Part } from "./findParts.tsx"
import { PlaceLine, Places, usePlaces } from "./Places.tsx"
import { firstFound, foundIt, setFind, setInside } from "./findState.ts"
import { useInside } from "./useInside.ts"

const Thumb = ({ m }: { m: Message }) => {
  const first = m.content?._tag === "media" ? m.content.items[0] : undefined
  const url = useMediaUrl(first?.kind === "image" ? first.id : null)
  return url ? <img src={url} alt="" className="h-12 w-12 shrink-0 rounded-tight object-cover" /> : null
}

export const FindInside = ({ inside, now }: { inside: Inside; now: number }) => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const query = useUi((u) => u.find?.query ?? "")
  const { list, state, more, again } = useInside(inside, query)
  const { conversationId, kind } = inside
  // The chat list isn't beside it on a phone: from here it is one press to another chat or Room.
  const places = usePlaces(conversationId, query.trim())
  const place = placeOf(store, conversationId).name
  const dir = directory(store)
  const title = t(kind === null ? "find.messages" : `media.${kind}`)
  const open = (m: Message) => {
    foundIt()
    void jumpToMessage(session, m.alsoSentToRoom ? { ...m, threadRootId: null } : m)
  }
  useEffect(() => {
    const newest = list[0]
    firstFound.go = newest ? () => open(newest) : null
    return () => {
      firstFound.go = null
    }
  })
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        role="group"
        aria-label={t("list.show")}
        className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto px-3 pb-1"
        style={{ scrollbarWidth: "none" }}
      >
        <Chip label={t("find.in", { name: iso(place) })} on end="close" onClick={() => setInside(null)} />
        {INSIDE_KINDS.map((k) => (
          <Chip
            key={k}
            label={t(`media.${k}`)}
            on={kind === k}
            onClick={() => setInside({ conversationId, kind: kind === k ? null : k })}
          />
        ))}
      </div>
      {connection === "offline" ? <Note className="mx-3 mt-2">{t("con.offlineTitle")}</Note> : null}
      <div
        data-search-results=""
        role="region"
        aria-label={t("search.results")}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-3"
      >
        <KeepLive />
        {state === "idle" ? (
          places.length > 0 ? (
            <Places places={places} query={query.trim()} onGo={foundIt} />
          ) : (
            <Empty icon="search" title={t("find.inTitle", { name: iso(place) })} text={t("find.inText")} />
          )
        ) : list.length === 0 && state === "searching" ? (
          <SkeletonRows label={t("search.searching")} rows={4} photo />
        ) : list.length === 0 && (state === "failed" || state === "offline") ? (
          <Failed title={t("find.inFailed")} onRetry={again} />
        ) : list.length === 0 ? (
          <div role="status" className="flex flex-auto flex-col">
            {query.trim() === "" && kind !== null ? (
              <Empty icon="search" title={t(`media.none.${kind}`)} text={t(`media.noneText.${kind}`)} />
            ) : (
              <Empty
                icon="search"
                title={t("find.nothing", { query: query.trim() })}
                text={t("find.inNothing")}
                action={
                  <Button variant="main" onClick={() => setFind("")}>
                    {t("find.clear")}
                  </Button>
                }
              />
            )}
          </div>
        ) : (
          <Part title={title}>
            {list.map((m) => {
              const who = whoOf(dir, m.authorId)
              return (
                <PlaceLine key={m.id} hit={m.id} lead={<WhoAvatar who={who} size={40} />} onClick={() => open(m)}>
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span dir="auto" className="min-w-0 flex-1 truncate text-sub font-semibold">
                      {who.name}
                      <span className="font-normal text-muted">
                        {` · ${m.threadRootId !== null && !m.alsoSentToRoom ? t("search.inThread") : place}`}
                      </span>
                    </span>
                    <span className="shrink-0 text-meta text-muted">{rowTime(m.createdAt, now)}</span>
                  </span>
                  <span className="flex items-start gap-2">
                    <span dir="auto" className="line-clamp-2 min-w-0 flex-1 text-sub wrap-anywhere text-ink-2">
                      <Hits text={snippet(messageLine(m), query)} query={query} />
                    </span>
                    {kind === "photos" ? <Thumb m={m} /> : null}
                  </span>
                </PlaceLine>
              )
            })}
            {more || state === "failed" ? (
              <li className="px-2">
                <Button variant="ghost" className="text-accent-text" onClick={more ?? again}>
                  {t("find.more")}
                </Button>
              </li>
            ) : null}
          </Part>
        )}
        {state !== "idle" && kind === null && query.trim() !== "" && places.length > 0 ? (
          <Places places={places} query={query.trim()} onGo={foundIt} />
        ) : null}
      </div>
    </div>
  )
}
