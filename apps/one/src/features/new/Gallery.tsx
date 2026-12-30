// The gallery of Bot templates: Nawah's, this server's and the community's. Pages of 30 load as it scrolls and only the
// rows on screen are drawn, so thousands of templates stay light. Also "Paste a GitHub link" and opening a file.
import {
  ALL_TEMPLATES,
  importTemplateFile,
  isGithubLink,
  loadTemplate,
  loadTemplates,
  resolveGithubTemplate,
  templateIdOfLink,
  templateKey,
  type TemplateQuery,
} from "@nawah/client"
import {
  type GithubTemplates,
  TEMPLATE_CATEGORIES,
  type TemplateFinding,
  type TemplateListing,
  type TemplatePage,
  type TemplatePreview,
  type TemplateRef,
} from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import * as UI from "one/ui"
import { type Ref, useEffect, useRef, useState } from "react"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Button, cn, Field, Icon, IconButton, Menu, SearchPill } from "../../ui/index.ts"
import {
  Chips,
  Forward,
  Heading,
  LinkRow,
  List,
  Note,
  NoRows,
  Page,
  PageHead,
  rowPress,
  TextButton,
} from "../bot/settings/parts.tsx"
import { pickFiles } from "../conversation/attach/pick.ts"
import { Badges, categoryIcon, categoryWords, Findings, originWords } from "./Preview.tsx"
import { Shown } from "./TemplateText.tsx"

/**
 * An app for a store has no templates of strangers (specs/bot-consent/SPEC.md §5): no Community, no "All", which holds it,
 * and no import from GitHub. Nawah's, this server's and a file stay.
 */
const STORE = process.env.ONE_PUBLIC_NAWAH_STORE === "1"

// ---- its state, kept while a preview is open ------------------------------------------------------------

export const useGallery = () => {
  const session = useSession()
  const [query, setQuery] = useState<TemplateQuery>(STORE ? { ...ALL_TEMPLATES, tab: "nawah" } : ALL_TEMPLATES)
  const [page, setPage] = useState<TemplatePage | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Goes up with each question asked, so a late answer to an older one is dropped. */
  const asked = useRef(0)
  const loading = useRef(false)
  /** The first row on screen, to come back to. */
  const top = useRef(0)

  const load = (by: TemplateQuery, before: TemplatePage | null) => {
    const mine = ++asked.current
    loading.current = true
    setError(null)
    session
      .run((call) => loadTemplates(call, by, before))
      .then(
        (next) => {
          if (asked.current !== mine) return
          loading.current = false
          setPage(next)
        },
        (e: Error) => {
          if (asked.current !== mine) return
          loading.current = false
          setError(e.message)
        },
      )
  }
  const first = (by: TemplateQuery) => {
    top.current = 0
    setPage(null)
    load(by, null)
  }
  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(typing.current), [])
  return {
    query,
    page,
    error,
    top,
    /** Loads it when the gallery first opens. */
    start: () => {
      if (page === null && !loading.current) load(query, null)
    },
    change: (patch: Partial<TemplateQuery>) => {
      const by = { ...query, ...patch }
      setQuery(by)
      clearTimeout(typing.current)
      if (patch.query === undefined) first(by)
      else typing.current = setTimeout(() => first(by), 200)
    },
    more: () => {
      if (page?.next && !loading.current) load(query, page)
    },
    retry: () => load(query, page),
  }
}
export type GalleryState = ReturnType<typeof useGallery>

// ---- the gallery ----------------------------------------------------------------------------------------

const Card = ({ template, open }: { template: TemplateListing; open: () => void }) => (
  <button
    type="button"
    data-template={template.name}
    className={cn(rowPress, "rounded-card bg-surface-2 py-3")}
    onClick={open}
  >
    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-pill bg-bot-soft text-bot">
      <Icon name={categoryIcon(template.category)} size={24} />
    </span>
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span dir="auto" className="text-name font-semibold wrap-anywhere">
        <Shown text={template.name} />
      </span>
      <span dir="auto" className="line-clamp-2 text-meta wrap-anywhere text-muted">
        <Shown text={template.description} />
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-muted">
        <span dir="auto">{template.author ? <Shown text={template.author.name} /> : originWords(template.status)}</span>
        {template.stars === null ? null : (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Icon name="star" size={14} />
            <span className="sr-only">{t("gal.stars")}</span>
            {formatNumber(template.stars)}
          </span>
        )}
        <Badges status={template.status} warnings={template.warnings} />
      </span>
    </span>
    <Forward />
  </button>
)

export const Gallery = ({
  state,
  open,
  openLink,
}: {
  state: GalleryState
  open: (ref: TemplateRef) => void
  openLink: () => void
}) => {
  useEffect(state.start, [])
  // Back from a preview: the row that was at the top, before the new list says it is at its start.
  const [from] = useState(() => state.top.current)
  const scroller = useRef<UI.VirtualListHandle>(null)
  useEffect(() => {
    if (from === 0) return
    const id = setTimeout(() => scroller.current?.scrollToIndex({ index: from, animated: false, viewPosition: 0 }), 0)
    return () => clearTimeout(id)
  }, [])
  const { query, page, error } = state
  const list = page?.templates ?? []
  const sorted = query.sort !== "stars"
  const community = page?.community.state
  const wantsCommunity = query.tab === "all" || query.tab === "community"
  const filter = (
    <Menu
      label={t("gal.filter")}
      items={[
        { value: "sort:stars", label: t("gal.sort.stars"), heading: t("gal.sort"), checked: !sorted },
        { value: "sort:newest", label: t("gal.sort.newest"), checked: sorted },
        {
          value: "cat:",
          label: t("gal.allCategories"),
          heading: t("gal.category"),
          separated: true,
          checked: query.category === null,
        },
        ...TEMPLATE_CATEGORIES.map((c) => ({
          value: `cat:${c}`,
          label: categoryWords(c),
          icon: categoryIcon(c),
          checked: query.category === c,
        })),
      ]}
      onPick={(v) =>
        v.startsWith("sort:")
          ? state.change({ sort: v === "sort:newest" ? "newest" : "stars" })
          : state.change({ category: v.slice("cat:".length) || null })
      }
      trigger={
        <IconButton
          icon="filter"
          label={t("gal.filter")}
          className={cn((sorted || query.category) && "text-accent-text")}
        />
      }
    />
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-3 px-5 pt-5 pb-3 max-md:pt-4">
        <SearchPill
          label={t("gal.search")}
          value={query.query}
          onChange={(v) => state.change({ query: v })}
          trailing={filter}
        />
        <Chips
          label={t("gal.where")}
          value={query.tab}
          options={[
            ...(STORE ? [] : [["all", t("gal.tab.all")] as const]),
            ["nawah", t("gal.fromNawah")],
            ["server", t("gal.fromServer")],
            ...(STORE ? [] : [["community", t("gal.fromCommunity")] as const]),
          ]}
          pick={(tab) => tab !== query.tab && state.change({ tab })}
        />
        <div className="-my-2 flex flex-wrap gap-x-4">
          <TextButton icon="link" onClick={openLink}>
            {t("gal.linkRow")}
          </TextButton>
          {query.category ? (
            <TextButton
              icon="close"
              label={t("gal.removeCategory", { name: categoryWords(query.category) })}
              onClick={() => state.change({ category: null })}
            >
              {categoryWords(query.category)}
            </TextButton>
          ) : null}
        </div>
        {wantsCommunity && (community === "off" || community === "waiting") ? (
          <Note tone="info">{t(community === "off" ? "gal.communityOff" : "gal.communityWaiting")}</Note>
        ) : null}
        {error && page ? <NoRows load={{ error, retry: state.retry }} empty="" /> : null}
      </div>
      {page === null || list.length === 0 ? (
        <div className="px-5" aria-live="polite">
          {/* With the community off, its own tab says so above. */}
          {page !== null && query.tab === "community" && community !== "on" ? null : (
            <NoRows
              load={page === null ? { error, retry: state.retry } : null}
              empty={t(query.query.trim() || query.category ? "gal.noneFound" : "gal.none")}
            />
          )}
        </div>
      ) : (
        <UI.VirtualList
          // Another question starts at its top.
          key={`${query.tab} ${query.category} ${query.sort}`}
          items={list}
          itemKey={(template) => templateKey(template.ref)}
          estimatedRowHeight={104}
          overscan={3}
          ref={scroller}
          onRange={({ first }) => {
            state.top.current = first
          }}
          onEndReached={state.more}
          style={{ flex: 1 }}
          renderItem={(template) => (
            <div className="px-5 pb-2 max-md:px-4">
              <Card template={template} open={() => open(template.ref)} />
            </div>
          )}
        />
      )}
    </div>
  )
}

// ---- a link or a file -----------------------------------------------------------------------------------

/** A file larger than any template isn't read. */
const MAX_FILE = 3 * 1024 * 1024

export const LinkPage = ({
  open,
  titleRef,
}: {
  open: (template: TemplatePreview) => void
  titleRef: Ref<HTMLHeadingElement>
}) => {
  const session = useSession()
  const [link, setLink] = useState("")
  const [busy, setBusy] = useState<"link" | "file" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [several, setSeveral] = useState<GithubTemplates["choices"]>([])
  const [findings, setFindings] = useState<ReadonlyArray<TemplateFinding>>([])
  const own = templateIdOfLink(link)
  const ready = own !== null || (!STORE && isGithubLink(link))

  const ask = (what: "link" | "file", run: () => Promise<unknown>) => {
    setBusy(what)
    setError(null)
    setFindings([])
    void run()
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(null))
  }
  const resolve = (from: string) =>
    ask("link", async () => {
      const id = templateIdOfLink(from)
      if (id) return open(await session.run((call) => loadTemplate(call, { _tag: "server", id })))
      const found = await session.run((call) => resolveGithubTemplate(call, from))
      if (found.template) return open(found.template)
      setSeveral(found.choices)
      setFindings(found.findings)
      if (found.choices.length === 0 && found.findings.length === 0) setError(t("gal.linkNone"))
    })
  const pick = () =>
    ask("file", async () => {
      const [file] = await pickFiles("file", 1)
      if (!file) return
      if (file.size > MAX_FILE) return setError(t("gal.fileTooBig"))
      const text = await (await fetch(file.uri)).text()
      const read = await session.run((call) => importTemplateFile(call, text))
      if (read.template) open(read.template)
      else setFindings(read.findings)
    })

  return (
    <Page>
      <PageHead titleRef={titleRef} title={t("gal.linkTitle")} lead={t("gal.linkLead")} />
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready && busy === null) resolve(link)
        }}
      >
        <Field
          label={t(STORE ? "gal.linkLabelOwn" : "gal.linkLabel")}
          type="url"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          maxLength={500}
          placeholder={STORE ? "https://" : "https://github.com/owner/repository"}
          value={link}
          onChange={(v) => {
            setLink(v)
            setSeveral([])
            setError(null)
          }}
        />
        <Button variant="main" type="submit" wide busy={busy === "link"} disabled={!ready || busy !== null}>
          {t("gal.linkOpen")}
        </Button>
      </form>
      <div aria-live="polite" className="flex flex-col gap-3 pt-3 empty:hidden">
        {error ? (
          <Note>
            <span dir="auto">{error}</span>
          </Note>
        ) : null}
        {findings.length > 0 ? (
          <>
            <Note>{t("gal.cantUse")}</Note>
            <Findings findings={findings} go={null} />
          </>
        ) : null}
      </div>
      {several.length > 0 ? (
        <>
          <Heading hint={t("gal.severalHint")}>{t("gal.several")}</Heading>
          <List label={t("gal.several")}>
            {several.map((choice) => (
              <li key={choice.path}>
                <LinkRow
                  icon="folder"
                  title={
                    <span dir="ltr">
                      <Shown text={choice.path === "" ? "/" : choice.path} />
                    </span>
                  }
                  onClick={() => resolve(choice.link)}
                />
              </li>
            ))}
          </List>
        </>
      ) : null}
      <Heading hint={t("gal.fileHint")}>{t("gal.file")}</Heading>
      <Button className="self-start" busy={busy === "file"} disabled={busy !== null} onClick={pick}>
        <Icon name="file" size={15} />
        {t("gal.fileOpen")}
      </Button>
    </Page>
  )
}
