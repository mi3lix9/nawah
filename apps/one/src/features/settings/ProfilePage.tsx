// Port of apps/web/src/features/settings/profile.ts: Settings › Profile, after Telegram's Edit Profile. The photo
// (View / Change / Remove from a menu on it) beside the name, then the @handle, each with a line on where it shows.
import { applyLive, botHandleInput, isBotHandle } from "@nawah/client"
import type { Person, PersonWithStatus } from "@nawah/contracts"
import { useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Button, cn, Icon, Menu } from "../../ui/index.ts"
import { photoKey, pickPhoto, putPhoto } from "./photo.ts"
import { MeAvatar } from "./SettingsNav.tsx"

const card = "rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-4 shadow-xs"
const hint = "px-1 pt-2 text-xs leading-relaxed text-[var(--muted)]"
const input =
  "h-10 w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-[var(--muted)] disabled:opacity-60"
const box =
  "flex h-10 items-center rounded-lg border bg-[var(--bg)] px-3 shadow-xs transition-[border-color,box-shadow] focus-within:ring-3 focus-within:ring-[var(--accent-soft)]"

const savedMe = (session: Session, person: Person) =>
  session.update((s) => applyLive(s, { _tag: "PersonChanged", person }, { openConversationId: null }))

/** The server's answer to a failed photo upload, inline. */
export const PhotoError = ({ reason }: { reason: string | null }) =>
  reason ? (
    <p role="alert" className="rounded-lg bg-[var(--warn-soft)] p-3 text-sm">
      {reason}
    </p>
  ) : null

/** Picks, uploads and shows my photo (or removes it with `remove`); a failure lands in `onError`. */
const usePhotoActions = (onError: (reason: string | null) => void) => {
  const session = useSession()
  const set = (photo: { readonly contentType: "image/jpeg"; readonly data: string } | null) =>
    session.call("me.setPhoto", { photo: photo as never }).then(
      (person) => {
        if (photo) putPhoto(photoKey(person), `data:image/jpeg;base64,${photo.data}`)
        savedMe(session, person)
      },
      (e: Error) => onError(e.message),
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

/** The big avatar: a camera badge says it can change, a dark overlay on hover says how. */
const PhotoButton = ({ me, onError }: { me: PersonWithStatus; onError: (r: string | null) => void }) => {
  const actions = usePhotoActions(onError)
  const key = photoKey(me.person)
  const face = (
    <>
      <MeAvatar me={me} size={88} alt={t("myPhoto")} />
      <span
        aria-hidden="true"
        className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 rounded-full bg-black/50 text-[11px] font-medium text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100"
      >
        <Icon name="camera" size={20} />
        {t("settings.changePhoto")}
      </span>
      <span
        aria-hidden="true"
        className="absolute -end-0.5 -bottom-0.5 flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-[var(--bg)] bg-[var(--accent)] text-[var(--accent-ink)] shadow-xs"
      >
        <Icon name="camera" size={15} />
      </span>
    </>
  )
  const cls =
    "group relative flex shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
  // No photo: a menu of one item is a detour, so the photo is the picker itself.
  if (!key)
    return (
      <button
        type="button"
        aria-label={t("settings.changePhoto")}
        className={cn(cls, "cursor-pointer")}
        onClick={() => void actions.change()}
      >
        {face}
      </button>
    )
  return (
    <Menu
      label={t("settings.photoOptions")}
      side="bottom"
      align="start"
      items={[
        { value: "view", label: t("settings.viewPhoto"), icon: "image" },
        { value: "change", label: t("settings.changePhoto"), icon: "camera" },
        { value: "remove", label: t("settings.removePhoto"), icon: "trash", danger: true },
      ]}
      onPick={(v) =>
        v === "view"
          ? openSheet({ _tag: "PhotoView", key, name: me.person.displayName })
          : v === "change"
            ? void actions.change()
            : actions.remove()
      }
      trigger={
        <button type="button" aria-label={t("settings.photoOptions")} className={cls}>
          {face}
        </button>
      }
    />
  )
}

export const ProfilePage = ({ me }: { me: PersonWithStatus }) => {
  const session = useSession()
  const p = me.person
  const [nameDraft, setName] = useState<string | null>(null)
  const [handleDraft, setHandle] = useState<string | null>(null)
  const [handleTaken, setHandleTaken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const name = nameDraft ?? p.displayName
  const handle = handleDraft ?? p.handle
  const trimmed = name.trim()
  const nameOk = trimmed !== "" && trimmed.length <= 60
  const handleOk = isBotHandle(handle)
  const changed = trimmed !== p.displayName || handle !== p.handle
  const handleError = handleTaken ?? (handleOk ? null : t("mySettings.handleRule"))

  /** Saves the name and, when changed, the @handle in one call. */
  const submit = () => {
    if (!changed || busy) return
    if (!nameOk) return setError(t("mySettings.nameLength"))
    if (!handleOk) return setHandleTaken(t("mySettings.handleRule"))
    setBusy(true)
    setError(null)
    setHandleTaken(null)
    session
      .call(
        "me.update",
        handle === p.handle ? { displayName: trimmed } : { displayName: trimmed, handle: handle as never },
      )
      .then(
        (person) => {
          savedMe(session, person)
          setName(null)
          setHandle(null)
        },
        // A taken handle shows under the handle field.
        (e: Error & { _tag?: string }) =>
          e._tag === "Conflict" ? setHandleTaken(t("mySettings.handleTaken")) : setError(e.message),
      )
      .finally(() => setBusy(false))
  }

  return (
    <form
      aria-label={t("mySettings.profile")}
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <div>
        <div className={cn(card, "flex items-center gap-5 max-sm:flex-col max-sm:items-stretch")}>
          <div className="max-sm:self-center">
            <PhotoButton me={me} onError={setPhotoError} />
          </div>
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">
            {t("mySettings.name")}
            <span
              className={cn(
                box,
                nameOk ? "border-[var(--rule-strong)] focus-within:border-[var(--accent)]" : "border-[var(--danger)]",
              )}
            >
              <input
                aria-label={t("displayName")}
                aria-invalid={!nameOk}
                maxLength={60}
                autoComplete="name"
                dir="auto"
                className={input}
                value={name}
                onChange={(e) => {
                  setName(e.currentTarget.value)
                  setError(null)
                }}
              />
            </span>
          </label>
        </div>
        <p className={hint}>{t("mySettings.nameNote")}</p>
      </div>
      <PhotoError reason={photoError} />
      <div>
        <div className={card}>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("mySettings.handle")}
            <span
              dir="ltr"
              className={cn(
                box,
                handleError
                  ? "border-[var(--danger)]"
                  : "border-[var(--rule-strong)] focus-within:border-[var(--accent)]",
              )}
            >
              <span aria-hidden="true" className="pe-0.5 text-[15px] text-[var(--muted)]">
                @
              </span>
              <input
                aria-label={t("mySettings.handle")}
                aria-invalid={handleError !== null}
                aria-describedby="handle-help"
                maxLength={30}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                className={input}
                value={handle}
                onChange={(e) => {
                  setHandle(botHandleInput(e.currentTarget.value))
                  setHandleTaken(null)
                }}
              />
            </span>
          </label>
          <p
            id="handle-help"
            role={handleError ? "alert" : undefined}
            className={cn("pt-2 text-xs", handleError ? "text-[var(--danger)]" : "text-[var(--muted)]")}
          >
            {handleError ?? t("mySettings.handleRule")}
          </p>
        </div>
        <p className={hint}>{t("mySettings.handleNote", { handle: handleError ? p.handle : handle })}</p>
      </div>
      {error ? (
        <p role="alert" className="rounded-xl bg-[var(--warn-soft)] p-3 text-sm">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button
          variant="primary"
          type="submit"
          className="min-w-24"
          disabled={!changed || !nameOk || !handleOk || busy}
        >
          {busy ? t("mySettings.saving") : t("common.save")}
        </Button>
      </div>
    </form>
  )
}
