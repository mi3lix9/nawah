import type { Channel } from "@nawah/contracts"
import { useState } from "react"
import { back } from "../../../app/nav.ts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, Icon, Note, useToast } from "../../../ui/index.ts"
import { pickPhoto } from "../../group/pick.ts"
import { ChannelAvatar } from "../../shell/avatars.tsx"
import { useChannelActions } from "../data.ts"
import { answersOf, ChannelFields, type ChannelForm, errorsOf, type FormErrors, refused } from "../form.tsx"
import { SidePage } from "../SidePage.tsx"

export const EditPage = ({ channel }: { channel: Channel }) => {
  const { connection } = useSessionState()
  const act = useChannelActions()
  const toast = useToast()
  const [form, setForm] = useState<ChannelForm>({
    name: channel.name,
    about: channel.about ?? "",
    visibility: channel.visibility,
    handle: channel.handle ? `@${channel.handle}` : "",
  })
  const [errors, setErrors] = useState<FormErrors>({})
  const [busy, setBusy] = useState<"photo" | "form" | null>(null)
  const offline = connection === "offline"
  const save = () => {
    const wrong = errorsOf(form)
    setErrors(wrong)
    if (wrong.name || wrong.handle) return
    setBusy("form")
    act
      .update(channel, answersOf(form))
      .then(
        () => {
          toast(t("ch.saved"))
          back()
        },
        (e: { _tag?: string }) => setErrors(refused(e) ?? {}),
      )
      .finally(() => setBusy(null))
  }
  const setPhoto = (photo: Awaited<ReturnType<typeof pickPhoto>>) => {
    setBusy("photo")
    void act
      .setPhoto(channel.id, photo)
      .catch(() => {})
      .finally(() => setBusy(null))
  }
  return (
    <SidePage
      title={t("ch.edit")}
      deep
      foot={
        <Button variant="main" wide busy={busy === "form"} disabled={offline} onClick={save}>
          {t("common.save")}
        </Button>
      }
    >
      {offline ? <Note>{t("offlinePosts")}</Note> : null}
      <div className="flex flex-col items-center gap-3 pb-2">
        <ChannelAvatar channel={channel} size={92} />
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            busy={busy === "photo"}
            disabled={offline}
            onClick={() =>
              void pickPhoto().then(
                (photo) => photo && setPhoto(photo),
                (e: Error) => toast(e.message),
              )
            }
          >
            <Icon name="camera" size={20} />
            {t("ch.changePhoto")}
          </Button>
          {channel.photoUpdatedAt === null ? null : (
            <Button disabled={offline || busy === "photo"} onClick={() => setPhoto(null)}>
              {t("ch.removePhoto")}
            </Button>
          )}
        </div>
      </div>
      <form
        className="px-1 [--row-ground:var(--bubble)]"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <ChannelFields form={form} onChange={setForm} errors={errors} />
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true">
          {t("common.save")}
        </button>
      </form>
    </SidePage>
  )
}
