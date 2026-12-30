// The short pages: Language, Help and about, Keyboard shortcuts.
import { type LocalePref, resolveLocale } from "@nawah/ui/i18n"
import { POLICY_PAGES, type ServerLanguage } from "@nawah/contracts"
import { One } from "one"
import { restart } from "../../app/restart" // no extension: the platform file wins
import { type ReactNode, useState } from "react"
import { policyHref, settingsHref } from "../../app/nav.ts"
import { type AllKey, iso, t } from "../../i18n.ts"
import { useAuth, useSessionState } from "../../session/provider.tsx"
import { readPref, writePref } from "../../session/storage.ts"
import { Choice, Row, RowGroup, Section } from "../../ui/index.ts"
import { POLICY_ICONS } from "../policies/PolicyPages.tsx"
import { Page } from "./pieces.tsx"

/** The language picked, else the one the server starts people in. */
const savedLocale = (server: ServerLanguage): LocalePref => {
  const v = readPref("locale") ?? server
  return v === "en" || v === "ar" ? v : "system"
}

/** The language is read once at startup, so a new choice saves and starts the app again. */
export const LanguagePage = () => {
  const { info } = useAuth()
  const [pref, setPref] = useState(() => savedLocale(info.rules.language))
  const device = resolveLocale(
    null,
    One.Localization.getLocales().map((l) => l.languageTag),
  )
  // Each language in its own words, so anyone can find theirs; the line under it is in the running language.
  const other = (name: string, here: string) => (name === here ? {} : { sub: here })
  return (
    <Page title={t("me.language")} root local>
      <Section hint={t("languageHint")}>
        <Choice<LocalePref>
          label={t("me.language")}
          value={pref}
          options={[
            { value: "system", label: t("set.sameAsDevice"), sub: device === "ar" ? "العربية" : "English" },
            { value: "en", label: "English", ...other("English", t("langEnglish")) },
            { value: "ar", label: "العربية", ...other("العربية", t("langArabic")) },
          ]}
          onPick={(v) => {
            setPref(v)
            writePref("locale", v)
            restart()
          }}
        />
      </Section>
    </Page>
  )
}

const SOURCE = "https://github.com/mi3lix9/nawah"

/** Who runs this server, and its policies. */
const AboutServer = () => {
  const { server } = useSessionState().store
  const { contact, operator, policiesVersion } = server
  if (policiesVersion === null) return <p className="m-0 px-3 py-2 text-sub text-muted">{t("pol.unsaid")}</p>
  return (
    <>
      <Section title={t("pol.server")}>
        <RowGroup>
          <Row icon="user" label={t("pol.runBy")} value={<bdi>{operator}</bdi>} />
          {contact ? (
            <Row
              icon="chat"
              label={t("pol.contact")}
              sub={iso(contact)}
              onClick={() => void One.Linking.open(`mailto:${contact}`)}
            />
          ) : null}
        </RowGroup>
      </Section>
      <RowGroup>
        {POLICY_PAGES.map((page) => (
          <Row key={page} icon={POLICY_ICONS[page]} label={t(`pol.${page}`)} href={policyHref(page)} />
        ))}
      </RowGroup>
    </>
  )
}

export const AboutPage = () => (
  <Page title={t("set.about")} root local>
    <div className="flex flex-col items-center gap-2 py-6">
      <img src="/favicon.svg" alt="" width={72} height={72} className="h-18 w-18" />
      <b className="text-title font-bold">Nawah</b>
    </div>
    <AboutServer />
    <RowGroup>
      {process.env.ONE_PLATFORM === "web" ? (
        <Row icon="keyboard" label={t("set.keys")} href={settingsHref("keys")} />
      ) : null}
      <Row icon="code" label={t("about.source")} sub={t("about.open")} onClick={() => void One.Linking.open(SOURCE)} />
    </RowGroup>
  </Page>
)

const Kbd = ({ children }: { children: string }) => (
  <kbd className="inline-flex min-w-8 justify-center rounded-tight bg-field px-2 py-1 font-sans text-meta font-semibold text-ink">
    {children}
  </kbd>
)

/** The shortcuts the app has. A screen that adds one adds it here. */
const KEYS: ReadonlyArray<readonly [title: AllKey, keys: ReadonlyArray<readonly [AllKey, ReadonlyArray<string>]>]> = [
  [
    "keys.anywhere",
    [
      ["keys.search", ["Ctrl", "K"]],
      ["keys.list", ["Ctrl", "B"]],
      ["keys.close", ["Esc"]],
      ["keys.move", ["Alt", "↑ ↓"]],
    ],
  ],
  [
    "keys.writing",
    [
      ["keys.send", ["Enter"]],
      ["keys.line", ["Shift", "Enter"]],
      ["keys.editLast", ["↑"]],
      ["keys.undo", ["Ctrl", "Z"]],
    ],
  ],
  [
    "keys.menu",
    [
      ["body.reply", ["R"]],
      ["body.replyInThread", ["T"]],
      ["talk.copy", ["C"]],
      ["body.edit", ["E"]],
    ],
  ],
]

const Shortcut = ({ label, keys }: { label: ReactNode; keys: ReadonlyArray<string> }) => (
  <div className="flex min-h-13 items-center gap-3 px-3 py-2">
    <span className="min-w-0 flex-1 text-body leading-snug wrap-anywhere">{label}</span>
    <span dir="ltr" className="flex shrink-0 gap-1">
      {keys.map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
    </span>
  </div>
)

export const KeysPage = () => (
  <Page title={t("set.keys")} local>
    {KEYS.map(([title, keys], i) => (
      <Section key={title} title={t(title)} hint={i === 0 ? t("keys.mac") : undefined}>
        <RowGroup>
          {keys.map(([label, k]) => (
            <Shortcut key={label} label={t(label)} keys={k} />
          ))}
        </RowGroup>
      </Section>
    ))}
  </Page>
)
