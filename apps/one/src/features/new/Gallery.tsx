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
import { Button, cn, Icon, IconButton, Input, Menu, SearchField } from "../../ui/index.ts"
import { Chips, focusRing, Heading, LinkRow, List, Note, NoRows, Page, PageHead, Tile } from "../bot/settings/parts.tsx"
import { pickFiles } from "../conversation/attach/pick.ts"
import { Field, usePhone } from "./parts.tsx"
import { Badges, categoryIcon, categoryWords, Findings, originWords } from "./Preview.tsx"
import { Shown } from "./TemplateText.tsx"

// ---- its state, kept while a preview is open ------------------------------------------------------------

export const useGallery = () => {
  const session = useSession()
  const [query, setQuery] = useState<TemplateQuery>(ALL_TEMPLATES)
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
    className={cn(
      "flex min-w-0 flex-col gap-1.5 rounded-xl border border-[var(--rule)] p-3 text-start transition-colors hover:bg-[var(--hover)]",
      focusRing,
    )}
    onClick={open}
  >
    <span className="flex w-full items-start justify-between gap-2">
      <Tile icon={categoryIcon(template.category)} />
      <span className="flex min-w-0 flex-wrap justify-end gap-1">
        <Badges status={template.status} warnings={template.warnings} />
        {template.stars === null ? null : (
          <span className="inline-flex items-center gap-1 text-xs text-[var(--muted)] tabular-nums">
            <Icon name="star" size={12} />
            <span className="sr-only">{t("gal.stars")}</span>
            {formatNumber(template.stars)}
          </span>
        )}
      </span>
    </span>
    <span dir="auto" className="line-clamp-1 w-full text-sm font-semibold [overflow-wrap:anywhere]">
      <Shown text={template.name} />
    </span>
    <span dir="auto" className="line-clamp-2 w-full text-[12.5px] text-[var(--muted)] [overflow-wrap:anywhere]">
      <Shown text={template.description} />
    </span>
    <span className="mt-auto flex w-full justify-between gap-2 pt-1 text-xs text-[var(--muted)]">
      <span dir="auto" className="min-w-0 truncate">
        {template.author ? <Shown text={template.author.name} /> : originWords(template.status)}
      </span>
      <span className="shrink-0">{categoryWords(template.category)}</span>
    </span>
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
  const phone = usePhone()
  const columns = phone ? 1 : 3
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
  const rows = Array.from({ length: Math.ceil(list.length / columns) }, (_, i) =>
    list.slice(i * columns, (i + 1) * columns),
  )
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
          size={16}
          label={t("gal.filter")}
          className={cn("h-7 w-7 max-md:h-11 max-md:w-11", (sorted || query.category) && "text-[var(--accent)]")}
        />
      }
    />
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-3 px-5 pt-5 pb-3 max-md:px-4 max-md:pt-4">
        <div className="flex gap-2">
          <SearchField
            label={t("gal.search")}
            value={query.query}
            onChange={(v) => state.change({ query: v })}
            trailing={filter}
            className="h-9 flex-1 max-md:h-11"
          />
          <Button className="max-md:h-11 max-md:px-3" onClick={openLink}>
            <Icon name="link" size={15} />
            {t(phone ? "gal.pasteShort" : "gal.paste")}
          </Button>
        </div>
        <Chips
          label={t("gal.where")}
          value={query.tab}
          options={[
            ["all", t("gal.tab.all")],
            ["nawah", t("gal.fromNawah")],
            ["server", t("gal.fromServer")],
            ["community", t("gal.fromCommunity")],
          ]}
          pick={(tab) => tab !== query.tab && state.change({ tab })}
        />
        {query.category ? (
          <button
            type="button"
            className={cn(
              "inline-flex min-h-8 items-center gap-1.5 self-start rounded-full bg-[var(--accent-soft)] px-3 text-[13px] max-md:min-h-11",
              focusRing,
            )}
            aria-label={t("gal.removeCategory", { name: categoryWords(query.category) })}
            onClick={() => state.change({ category: null })}
          >
            {categoryWords(query.category)}
            <Icon name="close" size={12} />
          </button>
        ) : null}
        {wantsCommunity && (community === "off" || community === "waiting") ? (
          <Note tone="info">{t(community === "off" ? "gal.communityOff" : "gal.communityWaiting")}</Note>
        ) : null}
        {error && page ? <NoRows load={{ error, retry: state.retry }} empty="" /> : null}
      </div>
      {page === null || list.length === 0 ? (
        <div className="px-5 max-md:px-4" aria-live="polite">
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
          key={`${columns} ${query.tab} ${query.category} ${query.sort}`}
          items={rows}
          itemKey={(row) => templateKey(row[0]!.ref)}
          estimatedRowHeight={150}
          overscan={3}
          ref={scroller}
          onRange={({ first }) => {
            state.top.current = first
          }}
          onEndReached={state.more}
          style={{ flex: 1 }}
          renderItem={(row) => (
            <div className="grid grid-cols-1 gap-2 px-5 pb-2 max-md:px-4 md:grid-cols-3">
              {row.map((template) => (
                <Card key={templateKey(template.ref)} template={template} open={() => open(template.ref)} />
              ))}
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
  const ready = own !== null || isGithubLink(link)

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
        <Field label={t("gal.linkLabel")}>
          <Input
            dir="ltr"
            inputMode="url"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            maxLength={500}
            placeholder="https://github.com/owner/repository"
            className="max-md:h-11 max-md:text-[16px]"
            value={link}
            onChange={(e) => {
              setLink(e.currentTarget.value)
              setSeveral([])
              setError(null)
            }}
          />
        </Field>
        <Button variant="primary" type="submit" className="self-start max-md:h-11" disabled={!ready || busy !== null}>
          {t(busy === "link" ? "common.loading" : "gal.linkOpen")}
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
      <Button className="self-start max-md:h-11" disabled={busy !== null} onClick={pick}>
        <Icon name="file" size={15} />
        {t("gal.fileOpen")}
      </Button>
    </Page>
  )
}
