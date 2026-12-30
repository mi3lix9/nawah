// `/privacy`, `/terms`, `/rules`, `/child-safety`, `/support`: a page of their own for whoever isn't signed in, a page of
// the app for whoever is, and a sheet over a page that must keep what was typed.
import { POLICY_PAGES, type PolicyLang, type PolicyPage } from "@nawah/contracts"
import { dirOf } from "@nawah/ui/i18n"
import { useActiveParams } from "one"
import { type ReactNode, useState } from "react"
import { deleteAccountHref, homeHref, navigate, policyHref, replace } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { useAuth } from "../../session/provider.tsx"
import { IconButton, type IconName, Row, RowGroup, Section, Sheet } from "../../ui/index.ts"
import { ServerMark, START_TOP, StartGround } from "../auth/StartPage.tsx"
import { PanePage } from "../profile/PanePage.tsx"
import { LangButton, PolicyBody, usePolicy, usePolicyLang } from "./PolicyBody.tsx"

export const POLICY_ICONS: Readonly<Record<PolicyPage, IconName>> = {
  privacy: "shield",
  terms: "file",
  rules: "users",
  "child-safety": "heart",
  support: "info",
}

const open = (page: PolicyPage) => void navigate(policyHref(page))
const go = (path: string) => void navigate(path)

/** The address may name a language: `/privacy?lang=ar`. */
const useNamedLang = () => usePolicyLang(useActiveParams<{ lang?: string }>().lang)

/** The other pages of this server; `page` null: from `/delete-account`, which is one of them. */
export const Others = ({ page }: { page: PolicyPage | null }) => {
  const { info } = useAuth()
  return (
    <Section title={t("pol.others")}>
      <RowGroup>
        {POLICY_PAGES.filter((p) => p !== page).map((p) => (
          <Row key={p} icon={POLICY_ICONS[p]} label={t(`pol.${p}`)} href={policyHref(p)} />
        ))}
        {page !== null && info.accountDeletion ? (
          <Row icon="trash" label={t("del.title")} href={deleteAccountHref} />
        ) : null}
      </RowGroup>
    </Section>
  )
}

/** A page of the server's for anyone, alone on the screen. `lang`: when it isn't the app's own. */
export const PublicPage = ({
  title,
  lang,
  end,
  children,
}: {
  title: string
  lang?: PolicyLang | undefined
  end: ReactNode
  children: ReactNode
}) => {
  const { info } = useAuth()
  return (
    <StartGround card={false} pane>
      <div
        className="mx-auto flex w-full max-w-170 flex-col gap-4 px-5 text-ink"
        style={{ paddingTop: START_TOP, paddingBottom: "max(32px, calc(8px + env(safe-area-inset-bottom)))" }}
      >
        <header className="-mx-2 flex min-h-hit items-center gap-2">
          <IconButton label={t("start.toStart")} icon="back" onClick={() => void replace(homeHref)} />
          <ServerMark info={info} />
          <span className="flex-1" />
          {end}
        </header>
        <h1
          className="m-0 text-page leading-tight font-bold wrap-anywhere"
          {...(lang === undefined ? {} : { lang, dir: dirOf(lang) })}
        >
          {title}
        </h1>
        {children}
      </div>
    </StartGround>
  )
}

/** Signed out: alone on the page. */
export const PublicPolicy = ({ page }: { page: PolicyPage }) => {
  const { lang, other } = useNamedLang()
  const policy = usePolicy(page, lang)
  const there = typeof policy.doc === "object"
  return (
    <PublicPage
      title={typeof policy.doc === "object" ? policy.doc.title : t(`pol.${page}`)}
      lang={there ? lang : undefined}
      end={there ? <LangButton other={other} /> : null}
    >
      <PolicyBody {...policy} onPage={open} onPath={go} />
      {there ? <Others page={page} /> : null}
    </PublicPage>
  )
}

/** Signed in: under Help and about. */
export const PolicyPane = ({ page }: { page: PolicyPage }) => {
  const { lang, other } = useNamedLang()
  const policy = usePolicy(page, lang)
  const there = typeof policy.doc === "object"
  return (
    <PanePage
      nested
      title={typeof policy.doc === "object" ? policy.doc.title : t(`pol.${page}`)}
      end={there ? <LangButton other={other} /> : null}
    >
      <div className="rounded-card bg-bubble p-4">
        <PolicyBody {...policy} onPage={open} onPath={go} />
      </div>
      {there ? <Others page={page} /> : null}
    </PanePage>
  )
}

/** Over sign-up: a link in it opens the next page in the same sheet, with Back. */
export const PolicySheet = ({ page, onClose }: { page: PolicyPage; onClose: () => void }) => {
  const [pages, setPages] = useState<ReadonlyArray<PolicyPage>>([page])
  const now = pages.at(-1)!
  const { lang, other } = usePolicyLang()
  const policy = usePolicy(now, lang)
  const title = typeof policy.doc === "object" ? policy.doc.title : t(`pol.${now}`)
  return (
    <Sheet
      open
      onCancel={onClose}
      label={title}
      title={title}
      className="md:max-w-150"
      {...(pages.length > 1 ? { onBack: () => setPages((p) => p.slice(0, -1)) } : {})}
    >
      <div key={now} className="px-4 pb-6">
        {typeof policy.doc === "object" ? (
          <div className="-mx-3 -mt-2">
            <LangButton other={other} />
          </div>
        ) : null}
        <PolicyBody
          {...policy}
          onPage={(p) => setPages((all) => [...all, p])}
          onPath={(path) => {
            onClose()
            go(path)
          }}
        />
      </div>
    </Sheet>
  )
}
