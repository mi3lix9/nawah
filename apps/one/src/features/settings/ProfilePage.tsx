// Settings › Profile: my photo, my name (it saves as I stop typing), my @handle and my status.
import { applyLive, botHandleInput, isBotHandle, type Store } from "@nawah/client"
import type { Person } from "@nawah/contracts"
import { useState } from "react"
import { navigate, settingsHref } from "../../app/nav.ts"
import { customWords } from "../../app/select.ts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { inOrder } from "../../session/inOrder.ts"
import { inStore, saveInTurn } from "../../session/saveInTurn.ts"
import type { Session } from "../../session/session.ts"
import { Button, cn, Field, Icon, Menu, press, Row, RowGroup, Section, Sheet } from "../../ui/index.ts"
import { dotLabel } from "@nawah/ui/names"
import { PersonAvatar } from "../shell/avatars.tsx"
import { useMyStatus } from "../status/rows.tsx"
import { photoKey, pickPhoto, putPhoto } from "./photo.ts"
import { Lead, NotSaved, Page, useOffline, useSavedName } from "./pieces.tsx"
import { markSaved, useSaves } from "./save.ts"

const withMe = (s: Store, person: Person) =>
  applyLive(s, { _tag: "PersonChanged", person }, { openConversationId: null })
const savedMe = (session: Session, person: Person) => session.update((s) => withMe(s, person))
/** My name and my handle go to the server together. */
const ME = "me"

/** Picks and saves my photo, or takes it away; what went wrong goes to `onError`. */
const usePhotoActions = (onError: (reason: string | null) => void) => {
  const session = useSession()
  const set = (photo: { readonly contentType: "image/jpeg"; readonly data: string } | null) =>
    session.call("me.setPhoto", { photo: photo as never }).then(
      (person) => {
        if (photo) putPhoto(photoKey(person), `data:image/jpeg;base64,${photo.data}`)
        savedMe(session, person)
        markSaved()
      },
      () => onError(t("profile.photoNotSaved")),
    )
  return {
    change: async () => {
      onError(null)
      const r = await pickPhoto().catch(() => ({ problem: "notImage" as const }))
      if (!r) return
      if ("problem" in r) onError(t(r.problem === "notImage" ? "wallpaperNotImage" : "wallpaperTooBig"))
      else await set({ contentType: "image/jpeg", data: r.data })
    },
    remove: () => {
      onError(null)
      void set(null)
    },
  }
}

const MyPhoto = ({ me }: { me: Person }) => {
  const [error, setError] = useState<string | null>(null)
  const actions = usePhotoActions(setError)
  const offline = useOffline()
  const key = photoKey(me)
  const face = (
    <span className="relative inline-flex">
      <PersonAvatar person={me} size={96} />
      <span
        aria-hidden="true"
        className="absolute -end-1 -bottom-1 flex h-9 w-9 items-center justify-center rounded-pill border-2 border-bg bg-accent text-accent-ink"
      >
        <Icon name="camera" size={18} />
      </span>
    </span>
  )
  const photo = (label: string, onClick?: () => void) => (
    <button
      type="button"
      disabled={offline}
      className={cn("rounded-pill p-1", press)}
      {...(onClick ? { onClick } : {})}
    >
      <span className="sr-only">{label}</span>
      {face}
    </button>
  )
  return (
    <div className="flex flex-col items-center gap-2 py-3">
      {key ? (
        <Menu
          label={t("settings.photoOptions")}
          align="center"
          items={[
            { value: "view", label: t("settings.viewPhoto"), icon: "image" },
            { value: "change", label: t("settings.changePhoto"), icon: "camera" },
            { value: "remove", label: t("settings.removePhoto"), icon: "trash", danger: true, separated: true },
          ]}
          onPick={(v) =>
            v === "view"
              ? openSheet({ _tag: "PhotoView", key, name: me.displayName })
              : v === "change"
                ? void actions.change()
                : actions.remove()
          }
          trigger={photo(t("settings.photoOptions"))}
        />
      ) : (
        photo(t("settings.changePhoto"), () => void actions.change())
      )}
      <Button disabled={offline} onClick={() => void actions.change()}>
        {t("settings.changePhoto")}
      </Button>
      {error ? (
        <p role="alert" className="m-0 text-center text-sub wrap-anywhere text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}

const myName = (session: Session) =>
  inStore<string>(
    session,
    "me:name",
    (s) => s.me?.person.displayName,
    (s, displayName) => (s.me ? withMe(s, { ...s.me.person, displayName }) : s),
    ME,
  )

const NameField = ({ me }: { me: Person }) => {
  const session = useSession()
  const { save, row } = useSaves()
  const failed = row("name")
  // Nothing to try again: the words themselves have to change.
  const refused = failed.error !== undefined && failed.onRetry === undefined
  const name = useSavedName(
    me.displayName,
    (next) =>
      void save("name", () =>
        saveInTurn(
          myName(session),
          () => next,
          (displayName) => session.call("me.update", { displayName }).then((person) => person.displayName),
        ),
      ),
    refused,
  )
  return (
    <div className="flex flex-col gap-2 py-1">
      <Field
        label={t("mySettings.name")}
        value={name.value}
        maxLength={60}
        autoComplete="name"
        disabled={useOffline()}
        onChange={name.onChange}
        hint={t("profile.nameHint")}
        error={name.value.trim() === "" ? t("mySettings.nameLength") : refused ? failed.error! : null}
      />
      {refused ? null : <NotSaved {...failed} />}
    </div>
  )
}

const HandleSheet = ({ open, onClose, me }: { open: boolean; onClose: () => void; me: Person }) => {
  const session = useSession()
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const handle = draft ?? me.handle
  const close = () => {
    setDraft(null)
    setError(null)
    onClose()
  }
  const save = () => {
    if (busy) return
    if (handle === me.handle) return close()
    if (!isBotHandle(handle)) return setError(t("mySettings.handleRule"))
    setBusy(true)
    // The server takes both: the name as it is once what was typed there is saved.
    inOrder(ME, () =>
      session.call("me.update", {
        displayName: session.getState().store.me?.person.displayName ?? me.displayName,
        handle: handle as never,
      }),
    )
      .then(
        (person) => {
          savedMe(session, person)
          markSaved()
          close()
        },
        // Never the error's own words: they are the machine's, and don't say what to do.
        (e: Error & { _tag?: string }) =>
          setError(
            e._tag === "Conflict"
              ? t("profile.handleTaken", { a: `${handle}_1`, b: `the_${handle}` })
              : e._tag === "Invalid"
                ? t("mySettings.handleRule")
                : e._tag === "AgainstRules"
                  ? e.message
                  : t("profile.handleNotSaved"),
          ),
      )
      .finally(() => setBusy(false))
  }
  return (
    <Sheet
      open={open}
      onCancel={close}
      label={t("profile.handleTitle")}
      title={t("profile.handleTitle")}
      className="md:max-w-110"
      foot={
        <Button variant="main" wide busy={busy} disabled={useOffline()} onClick={save}>
          {t("common.save")}
        </Button>
      }
    >
      <form
        className="px-3 pb-2"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <Field
          label={t("mySettings.handle")}
          value={handle}
          maxLength={30}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          data-autofocus=""
          onChange={(v) => {
            setDraft(botHandleInput(v))
            setError(null)
          }}
          hint={t("mySettings.handleRule")}
          error={error}
        />
      </form>
    </Sheet>
  )
}

/** My card as somebody else sees it, with the way to Privacy, which decides who sees what. */
const SeenSheet = ({ open, onClose, me }: { open: boolean; onClose: () => void; me: Person }) => {
  const status = useMyStatus()
  const dot = status?.dnd ? "dnd" : (status?.presence ?? "offline")
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("profile.seenTitle")}
      title={t("profile.seenTitle")}
      className="md:max-w-110"
      foot={
        <Button
          wide
          onClick={() => {
            onClose()
            void navigate(settingsHref("privacy"))
          }}
        >
          {t("profile.openPrivacy")}
        </Button>
      }
    >
      <div className="flex flex-col items-center gap-1 px-4 pb-3 text-center">
        <PersonAvatar person={me} size={96} dot={dot} />
        <b dir="auto" className="pt-2 text-title leading-tight font-bold wrap-anywhere">
          {me.displayName}
        </b>
        <span className="text-sub text-muted">{iso(`@${me.handle}`)}</span>
        <span dir="auto" className="text-sub wrap-anywhere">
          {status?.custom ? customWords(status.custom) : dotLabel(dot)}
        </span>
        <Lead>{t("profile.seenHint")}</Lead>
      </div>
    </Sheet>
  )
}

export const ProfilePage = () => {
  const me = useSessionState().store.me?.person
  const custom = useMyStatus()?.custom
  const offline = useOffline()
  const [open, setOpen] = useState<"handle" | "seen" | null>(null)
  if (!me) return null
  const close = () => setOpen(null)
  return (
    <Page title={t("mySettings.profile")} root>
      <MyPhoto me={me} />
      <NameField me={me} />
      <Section hint={t("profile.handleHint")}>
        <RowGroup>
          <Row
            icon="user"
            label={t("mySettings.handle")}
            value={iso(`@${me.handle}`)}
            disabled={offline}
            onClick={() => setOpen("handle")}
          />
        </RowGroup>
      </Section>
      <RowGroup>
        <Row
          icon="smile"
          label={t("me.status")}
          {...(custom ? { sub: <bdi>{customWords(custom)}</bdi> } : { value: t("set.noStatus") })}
          disabled={offline}
          onClick={() => openSheet({ _tag: "Status" })}
        />
        <Row icon="eye" label={t("profile.seen")} onClick={() => setOpen("seen")} />
      </RowGroup>
      <HandleSheet open={open === "handle"} onClose={close} me={me} />
      <SeenSheet open={open === "seen"} onClose={close} me={me} />
    </Page>
  )
}
