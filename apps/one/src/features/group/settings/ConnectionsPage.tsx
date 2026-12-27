// Group settings › Connections (specs/bot-platform §6): outside services whose messages land in the Group's Rooms.
// Everyone sees the list; an admin adds, changes, turns off and removes them.
import { can, type GroupView, removeConnection, upsertConnection } from "@nawah/client"
import type { Connection, ConnectionDraft, ConnectionKind } from "@nawah/contracts"
import { One } from "one"
import { useState } from "react"
import { groupSettingsHref, replace } from "../../../app/nav.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import {
  Button,
  Confirm,
  Empty,
  Field,
  Icon,
  type IconName,
  Row,
  RowGroup,
  Section,
  Select,
  useToast,
} from "../../../ui/index.ts"
import { loadConnections, saveConnection, useLoad } from "../../agents/data.ts"
import { Lead, LookOnly, Page, Waiting } from "./Page.tsx"

const KINDS: ReadonlyArray<ConnectionKind> = ["email", "web-chat", "telegram", "webhook"]
export const CONNECTION_ICON = {
  email: "mail",
  "web-chat": "chat",
  telegram: "send",
  webhook: "code",
} as const satisfies Record<ConnectionKind, IconName>
/** The page of a new one: its kind in the id's place. */
const newId = (kind: ConnectionKind) => `new-${kind}`
const kindOfNew = (id: string) => KINDS.find((k) => newId(k) === id)

const embedSnippet = (src: string) => `<script src="${src}" async></script>`

/** One that is on now; whoever changes the Group opens it. */
export const ConnectionRow = ({ c, view }: { c: Connection; view: GroupView }) => {
  const admin = can(view.myPermissions, "ManageGroup")
  const groupId = view.group.id as string
  const room = iso(`#${view.rooms.find((r) => r.room.id === c.roomId)?.room.name ?? "?"}`)
  return (
    <Row
      icon={CONNECTION_ICON[c.kind]}
      label={<bdi>{c.name}</bdi>}
      // The address is a secret: only the Connection's own page shows it, when asked.
      sub={
        c.lastError ? (
          <span className="text-danger">{t("gs.stopped", { reason: iso(c.lastError) })}</span>
        ) : (
          t("gs.landsIn", { kind: t(`gs.conn.${c.kind}`), room })
        )
      }
      value={c.enabled ? "" : t("gs.connOff")}
      {...(admin ? { href: groupSettingsHref(groupId, "connections", c.id) } : {})}
    />
  )
}

export const ConnectionsPage = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  const groupId = view.group.id as string
  const { error, retry } = useLoad(groupId, loadConnections)
  const admin = can(view.myPermissions, "ManageGroup")
  const list = store.connections[groupId]
  return (
    <Page title={t("gs.connections")}>
      {list === undefined ? (
        <Waiting failed={error !== null} title={t("gs.connectionsFailed")} retry={retry} />
      ) : (
        <>
          <Lead>{t("gs.connectionsLead")}</Lead>
          {admin ? null : <LookOnly view={view} />}
          {list.length > 0 ? (
            <Section title={t("gs.onNow")}>
              <RowGroup>
                {list.map((c) => (
                  <ConnectionRow key={c.id} c={c} view={view} />
                ))}
              </RowGroup>
            </Section>
          ) : admin ? null : (
            <Empty icon="globe" title={t("gs.noConnections")} text={t("gs.noConnectionsText")} />
          )}
          {admin ? (
            <Section title={t("gs.addOne")} hint={t("ag.outsideHint")}>
              <RowGroup>
                {KINDS.map((k) => (
                  <Row
                    key={k}
                    icon={CONNECTION_ICON[k]}
                    label={t(`gs.conn.${k}`)}
                    sub={t(`gs.connSub.${k}`)}
                    href={groupSettingsHref(groupId, "connections", newId(k))}
                  />
                ))}
              </RowGroup>
            </Section>
          ) : null}
        </>
      )}
    </Page>
  )
}

/** One Connection, or a new one of a kind. The form starts from what is saved, so it waits for the list. */
export const ConnectionPage = ({ view, id }: { view: GroupView; id: string }) => {
  const { store } = useSessionState()
  const { error, retry } = useLoad(view.group.id, loadConnections)
  const kind = kindOfNew(id)
  const list = store.connections[view.group.id]
  const saved = list?.find((c) => c.id === id)
  if (kind) return <Form key={id} view={view} kind={kind} saved={undefined} />
  if (saved) return <Form key={id} view={view} kind={saved.kind} saved={saved} />
  return (
    <Page title={t("gs.connections")} nested>
      {list === undefined ? (
        <Waiting failed={error !== null} title={t("gs.connectionsFailed")} retry={retry} />
      ) : (
        <Empty icon="globe" title={t("gs.connGone")} />
      )}
    </Page>
  )
}

interface Fields {
  readonly name: string
  readonly roomId: string
  readonly enabled: boolean
  readonly from: string
}

const Form = ({ view, kind, saved }: { view: GroupView; kind: ConnectionKind; saved: Connection | undefined }) => {
  const session = useSession()
  const toast = useToast()
  const groupId = view.group.id
  const rooms = view.rooms.map((r) => r.room)
  /** What I changed here; the rest is what is saved, also when someone else changes it meanwhile. */
  const [mine, setMine] = useState<Partial<Fields>>({})
  const fieldsOf = (c: Connection | undefined): Fields => ({
    name: c?.name ?? t(`gs.conn.${kind}`),
    roomId: c?.roomId ?? rooms[0]?.id ?? "",
    enabled: c?.enabled ?? true,
    from: c?.fromAddress ?? "",
  })
  const { name, roomId, enabled, from } = { ...fieldsOf(saved), ...mine }
  const [key, setKey] = useState("")
  const [bad, setBad] = useState<"name" | "key" | null>(null)
  /** What the server said about the key. */
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)
  const changed =
    !saved ||
    name.trim() !== saved.name ||
    roomId !== saved.roomId ||
    enabled !== saved.enabled ||
    key.trim() !== "" ||
    from.trim() !== (saved.fromAddress ?? "")
  const save = async () => {
    if (busy) return
    if (name.trim() === "") return setBad("name")
    if (kind === "telegram" && !saved && key.trim() === "") return setBad("key")
    setBusy(true)
    // It goes whole: what I didn't touch is read again first.
    if (saved) await loadConnections(session, groupId).catch(() => {})
    const now = session.getState().store.connections[groupId]?.find((c) => c.id === saved?.id) ?? saved
    const all = { ...fieldsOf(now), ...mine }
    const draft: ConnectionDraft = {
      kind,
      name: all.name.trim(),
      roomId: all.roomId as never,
      enabled: all.enabled,
      ...(key.trim() ? { secret: key.trim() } : {}),
      ...(kind === "email" && all.from.trim() ? { fromAddress: all.from.trim() } : {}),
    }
    await saveConnection(session, groupId, saved?.id ?? null, draft).then(
      (c) => {
        setBusy(false)
        setKey("")
        setMine({})
        toast(t("gs.saved"))
        // A new one goes on to its own page, which has its address.
        if (!saved) void replace(groupSettingsHref(groupId, "connections", c.id))
      },
      (e: Error) => {
        setBusy(false)
        // About the key it is said by the key.
        if (kind === "telegram" && draft.secret !== undefined && (e as { _tag?: string })._tag === "Invalid")
          setRefused(e.message)
        else toast(e.message)
      },
    )
  }
  const remove = () =>
    saved &&
    session.call("connections.delete", { id: saved.id }).then(
      () => {
        void replace(groupSettingsHref(groupId, "connections"))
        session.update((s) => removeConnection(s, saved.id, groupId))
      },
      (e: Error) => toast(e.message),
    )
  return (
    <Page title={saved?.name ?? t(`gs.conn.${kind}`)} nested>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        {saved?.lastError ? (
          <p
            role="alert"
            className="m-0 flex items-start gap-2 rounded-control bg-warn-soft px-3 py-2 text-sub text-ink"
          >
            <Icon name="info" size={18} className="mt-0.5" />
            <span className="min-w-0 flex-1 wrap-anywhere">{saved.lastError}</span>
          </p>
        ) : null}
        <Lead>{t(`ag.conn.${kind}Hint`)}</Lead>
        <Field
          label={t("gs.name")}
          maxLength={60}
          value={name}
          error={bad === "name" ? t("gs.connNameBad") : null}
          onChange={(v) => {
            setBad(null)
            setMine({ ...mine, name: v })
          }}
        />
        {kind === "telegram" ? (
          <Field
            label={t("gs.connKey")}
            type="password"
            autoComplete="off"
            placeholder={t(saved ? "gs.connKeyKeep" : "gs.connKeyPaste")}
            hint={t("gs.connKeyHint")}
            error={bad === "key" ? t("gs.connKeyBad") : refused}
            value={key}
            onChange={(v) => {
              setBad(null)
              setRefused(null)
              setKey(v)
            }}
          />
        ) : null}
        {kind === "email" ? (
          <Field
            label={t("gs.connFrom")}
            type="email"
            placeholder="support@example.com"
            value={from}
            onChange={(v) => setMine({ ...mine, from: v })}
          />
        ) : null}
        <Select
          label={t("gs.landsInRow")}
          value={roomId}
          options={rooms.map((r) => ({ value: r.id as string, label: iso(`#${r.name}`) }))}
          onPick={(v) => setMine({ ...mine, roomId: v })}
          field
        />
        <RowGroup>
          <Row
            label={t("ag.on")}
            sub={t("gs.connOnSub")}
            on={enabled}
            onToggle={(on) => setMine({ ...mine, enabled: on })}
          />
        </RowGroup>
        {saved || kind === "telegram" ? null : (
          <p className="m-0 px-3 text-meta text-muted">{t(kind === "email" ? "gs.connAfterEmail" : "gs.connAfter")}</p>
        )}
        <Button type="submit" variant="main" wide busy={busy} disabled={!changed}>
          {t(saved ? "gs.save" : "gs.connect")}
        </Button>
      </form>
      {saved ? <Address connection={saved} /> : null}
      {saved ? (
        <Section>
          <RowGroup>
            <Row icon="trash" tone="danger" label={t("gs.connRemove")} onClick={() => setRemoving(true)} />
          </RowGroup>
        </Section>
      ) : null}
      <Confirm
        open={removing}
        onClose={() => setRemoving(false)}
        title={t("gs.connRemoveTitle")}
        text={t("gs.connRemoveText")}
        action={t("gs.remove")}
        icon="minus"
        onConfirm={() => void remove()}
      />
    </Page>
  )
}

/** Where the outside writes to: hidden until asked for (it is a secret), then to copy; and a new one for those with a key. */
const Address = ({ connection }: { connection: Connection }) => {
  const session = useSession()
  const toast = useToast()
  const [shown, setShown] = useState(false)
  const { kind, address } = connection
  const keyed = kind === "webhook" || kind === "email"
  if (!address) return null
  const text = kind === "web-chat" ? embedSnippet(address) : address
  return (
    <Section
      title={t(`ag.addr.${kind}`)}
      hint={[t(`ag.addr.${kind}Hint`), keyed ? t("ag.addr.secret") : null].filter(Boolean).join(" ")}
    >
      <RowGroup>
        {shown ? (
          <>
            <p dir="ltr" className="m-0 p-3 text-sub wrap-anywhere text-ink select-text">
              {text}
            </p>
            <Row
              icon="copy"
              label={t("gs.copy")}
              flat
              onClick={() =>
                void One.Clipboard.setString(text).then(
                  () => toast(t("gs.copied")),
                  () => toast(t("copyFailed")),
                )
              }
            />
          </>
        ) : (
          <Row icon="eye" label={t("ag.addr.show")} flat onClick={() => setShown(true)} />
        )}
        {keyed ? (
          <Row
            icon="link"
            label={t("ag.rotate")}
            flat
            onClick={() =>
              void session.call("connections.rotateKey", { id: connection.id }).then(
                (c) => {
                  session.update((s) => upsertConnection(s, c))
                  toast(t("ag.addr.rotated"))
                },
                (e: Error) => toast(e.message),
              )
            }
          />
        ) : null}
      </RowGroup>
    </Section>
  )
}
