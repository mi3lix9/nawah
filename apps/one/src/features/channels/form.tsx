// The questions a Channel is made with, and what they need to be answered with.
import { ChannelHandle, ChannelName, type ChannelVisibility } from "@nawah/contracts"
import { Schema } from "effect"
import { t } from "../../i18n.ts"
import { Choice, Field, Section } from "../../ui/index.ts"

const isName = Schema.is(ChannelName)
export const isHandle = Schema.is(ChannelHandle)
export const cleanHandle = (text: string) => text.trim().replace(/^@/, "").toLowerCase()

export interface ChannelForm {
  readonly name: string
  readonly about: string
  readonly visibility: ChannelVisibility
  readonly handle: string
}
export type FormErrors = { readonly [K in "name" | "handle"]?: string }

export const errorsOf = (f: ChannelForm): FormErrors => ({
  ...(isName(f.name.trim()) ? {} : { name: t("ch.nameBad") }),
  ...(f.visibility === "private" || isHandle(cleanHandle(f.handle)) ? {} : { handle: t("ch.handleBad") }),
})

/** As the server takes it. */
export const answersOf = (f: ChannelForm) => ({
  name: f.name.trim(),
  handle: f.visibility === "public" ? cleanHandle(f.handle) : null,
  about: f.about.trim() || null,
  visibility: f.visibility,
})

export const ChannelFields = ({
  form,
  onChange,
  errors,
  opens = false,
}: {
  form: ChannelForm
  onChange: (form: ChannelForm) => void
  errors: FormErrors
  /** In a sheet that opens ready to type; on a page the keyboard would cover half of it. */
  opens?: boolean
}) => (
  <div className="flex flex-col gap-4">
    <Field
      label={t("channel.name")}
      value={form.name}
      onChange={(name) => onChange({ ...form, name })}
      maxLength={80}
      placeholder={t("ch.nameHint")}
      error={errors.name ?? null}
      {...(opens ? { "data-autofocus": "" } : {})}
    />
    <Field
      label={t("ch.aboutLabel")}
      value={form.about}
      onChange={(about) => onChange({ ...form, about })}
      rows={2}
      maxLength={255}
      placeholder={t("ch.aboutHint")}
    />
    <Section title={t("ch.whoJoins")}>
      <div className="[--bubble:var(--row-ground,var(--field))]">
        <Choice
          label={t("ch.whoJoins")}
          value={form.visibility}
          onPick={(visibility) => onChange({ ...form, visibility })}
          options={[
            { value: "public", label: t("channel.public"), sub: t("ch.publicSub"), icon: "globe" },
            { value: "private", label: t("channel.private"), sub: t("ch.privateSub"), icon: "lock" },
          ]}
        />
      </div>
    </Section>
    {form.visibility === "public" ? (
      <Field
        label={t("prof.handle")}
        value={form.handle}
        onChange={(handle) => onChange({ ...form, handle })}
        maxLength={31}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        placeholder="@"
        hint={t("ch.handleRule")}
        error={errors.handle ?? null}
      />
    ) : null}
  </div>
)

/** What the server refused, by the question it is about; null: it is about none. */
export const refused = (e: { _tag?: string }): FormErrors | null =>
  e._tag === "Conflict" ? { handle: t("ch.handleTaken") } : null
