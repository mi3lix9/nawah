// The composer's paperclip. Phones (and narrow windows) get the attach sheet; desktop a popover with the same tabs,
// where Gallery, File and Audio open the system picker and the rest open their form. Picked, dropped or pasted
// files go through the preview before they are sent.
import { allowedAttachTabs, type AttachTab, fileTooBig } from "@nawah/client"
import type { NewContent } from "@nawah/contracts"
import { useWindowSize } from "one"
import { useState } from "react"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Icon, IconButton, Layer, Popover, Sheet, useToast } from "../../../ui/index.ts"
import { draftTarget, sendContent } from "../composer/send.ts"
import { ContactForm, LocationForm, PollForm, TodoForm } from "./AttachForms.tsx"
import { AttachSheet, TAB_ICON } from "./AttachSheet.tsx"
import { useFileDrop } from "./drop"
import { pickFiles, pickGallery } from "./pick.ts"
import type { Picked } from "./picked.ts"
import { Preview } from "./Preview.tsx"

const FORMS = { poll: PollForm, todo: TodoForm, location: LocationForm, contact: ContactForm } as const
type FormTab = keyof typeof FORMS

export const Attach = ({ draftKey, drop }: { draftKey: string; drop: boolean }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const target = draftTarget(store, draftKey)
  const tabs = target ? allowedAttachTabs(store, target.conversationId) : []
  const media = tabs.includes("gallery")
  const wide = useWindowSize().width >= 768
  const phone = process.env.ONE_PLATFORM !== "web" || !wide
  const [sheet, setSheet] = useState(false)
  const [menu, setMenu] = useState(false)
  const [form, setForm] = useState<FormTab | null>(null)
  const [files, setFiles] = useState<ReadonlyArray<Picked>>([])
  const fail = (e: unknown) => toast(e instanceof Error ? e.message : t("common.error"))

  /** The files this server takes; for the others a toast says the limit. */
  const fitting = (picked: ReadonlyArray<Picked>) => {
    const refusal = (f: Picked) => fileTooBig(store.server.rules, f.size)
    const why = picked.map(refusal).find((x) => x !== null)
    if (why) toast(why)
    return why ? picked.filter((f) => refusal(f) === null) : picked
  }
  const addFiles = (picked: ReadonlyArray<Picked>) => {
    const ok = fitting(picked)
    setFiles((x) => [...x, ...ok])
  }
  const dragging = useFileDrop(drop && media, addFiles)
  const sendFiles = (picked: ReadonlyArray<Picked>, caption: string) => {
    const ok = fitting(picked)
    if (ok.length > 0) sendContent(session, draftKey, { files: ok }, caption, toast)
    setFiles([])
    setSheet(false)
  }
  const send = (content: NewContent) => {
    sendContent(session, draftKey, { content }, "", toast)
    setForm(null)
    setSheet(false)
  }
  // Gallery takes photos and videos, File and Audio files; one kind per message.
  const more = () => {
    const kind = files[0]?.kind
    const pick = kind === "image" || kind === "video" ? pickGallery() : pickFiles(kind === "audio" ? "audio" : "file")
    pick.then(addFiles, fail)
  }
  const choose = (tab: AttachTab) => {
    setMenu(false)
    if (tab === "gallery") pickGallery().then(addFiles, fail)
    else if (tab === "file" || tab === "audio") pickFiles(tab).then(addFiles, fail)
    else setForm(tab)
  }

  const clip = (
    <IconButton
      label={t("attach.open")}
      icon="paperclip"
      size={19}
      className="h-9 w-9 shrink-0"
      aria-haspopup="dialog"
      data-attach=""
      onClick={phone ? () => setSheet(true) : undefined}
    />
  )
  const FormView = form ? FORMS[form] : null
  return (
    <>
      {phone ? (
        clip
      ) : (
        <Popover
          label={t("attach.open")}
          trigger={clip}
          open={menu}
          onOpenChange={setMenu}
          side="top"
          align="end"
          className="w-56 p-1"
        >
          <ul role="menu" aria-label={t("attach.tabs")} className="flex flex-col">
            {tabs.map((tab) => (
              <li key={tab}>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-start text-sm hover:bg-[var(--hover)]"
                  onClick={() => choose(tab)}
                >
                  <span className="text-[var(--accent)]">
                    <Icon name={TAB_ICON[tab]} size={18} />
                  </span>
                  {t(`attach.tab.${tab}`)}
                </button>
              </li>
            ))}
          </ul>
        </Popover>
      )}
      {sheet ? (
        <AttachSheet
          onClose={() => setSheet(false)}
          onSendFiles={sendFiles}
          onFiles={(f) => {
            setSheet(false)
            addFiles(f)
          }}
          onSendContent={send}
          tabs={tabs}
        />
      ) : null}
      {FormView ? (
        <Sheet label={t(`attach.tab.${form!}`)} open onCancel={() => setForm(null)}>
          <div className="flex flex-col gap-3 p-4">
            <div className="flex items-center gap-2">
              <h2 className="flex-1 text-base font-semibold">{t(`attach.tab.${form!}`)}</h2>
              <IconButton label={t("attach.close")} icon="close" onClick={() => setForm(null)} />
            </div>
            <FormView onSend={send} />
          </div>
        </Sheet>
      ) : null}
      <Preview
        files={files}
        onChange={setFiles}
        onMore={more}
        onSend={(c) => sendFiles(files, c)}
        onCancel={() => setFiles([])}
      />
      {dragging ? (
        <Layer>
          <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] p-6">
            <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg)] px-10 py-8 text-[var(--accent)]">
              <Icon name="paperclip" size={28} />
              <span className="text-base font-semibold">{t("attach.drop")}</span>
            </div>
          </div>
        </Layer>
      ) : null}
    </>
  )
}
