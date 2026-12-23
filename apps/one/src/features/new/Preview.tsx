// Everything a template brings, readable in full before a Bot is made from it. The same rows and pages show the owner
// what they are about to share.
import {
  canUseTemplate,
  findingPlace,
  templateBadge,
  type TemplatePlace,
  templateWarnings,
  triggerWords,
} from "@nawah/client"
import {
  type BotTemplatePackage,
  TEMPLATE_CATEGORIES,
  TEMPLATE_FINDING_RULES,
  type TemplateAuthor,
  type TemplateFinding,
  type TemplatePreview,
  type TemplateStatus,
} from "@nawah/contracts"
import { Link } from "one"
import type { ReactNode, Ref } from "react"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Avatar, Button, cn, Icon, type IconName } from "../../ui/index.ts"
import { focusRing, Heading, LinkRow, List, Note, Page, PageHead, rowClass, Words } from "../bot/settings/parts.tsx"
import { InfoRow } from "./parts.tsx"
import { FileSection, Shown, TextFile } from "./TemplateText.tsx"

// ---- words ---------------------------------------------------------------------------------------------

type Category = (typeof TEMPLATE_CATEGORIES)[number]
const isCategory = (c: string): c is Category => (TEMPLATE_CATEGORIES as ReadonlyArray<string>).includes(c)
/** A category this app doesn't know shows as it is written. */
export const categoryWords = (c: string) => (isCategory(c) ? t(`gal.cat.${c}`) : c)

const CATEGORY_ICONS: Record<Category, IconName> = {
  assistant: "chat",
  engineering: "terminal",
  product: "todo",
  research: "search",
  writing: "edit",
  marketing: "megaphone",
  sales: "tag",
  support: "contact",
  operations: "wrench",
  finance: "poll",
  legal: "shield",
  personal: "user",
  bots: "bot",
}
export const categoryIcon = (c: string): IconName => (isCategory(c) ? CATEGORY_ICONS[c] : "bot")

export const originWords = (status: TemplateStatus) =>
  t(
    status.origin === "nawah"
      ? "gal.fromNawah"
      : status.origin === "server"
        ? "gal.fromServer"
        : status.origin === "github"
          ? "gal.fromGithub"
          : status.origin === "file"
            ? "gal.fromFile"
            : "gal.fromCommunity",
  )

type Rule = (typeof TEMPLATE_FINDING_RULES)[number]
const isRule = (rule: string): rule is Rule => (TEMPLATE_FINDING_RULES as ReadonlyArray<string>).includes(rule)
const ruleWords = (f: TemplateFinding) => (isRule(f.rule) ? t(`gal.rule.${f.rule}`) : f.message)

const TEXT_NAMES = { soul: "share.part.soul", instructions: "bs.instructions" } as const
/** The parts of nawah-bot.json that have a name on screen. */
const FIELDS = ["name", "description", "category", "license", "author", "photo", "connect", "firstTask"] as const
const fieldWords = (field: string | null): string | null => {
  const root = FIELDS.find((name) => name === field?.split(/[.[]/)[0])
  return root ? t(`share.part.${root}`) : null
}
/** "Instructions, line 12", or the file's own name. */
const whereWords = (f: TemplateFinding): string | null => {
  const place = findingPlace(f)
  const file =
    place?.part === "recipe"
      ? t(TEXT_NAMES[place.file === "soul" ? "soul" : "instructions"])
      : place?.part === "automations"
        ? t("bs.tasks")
        : (fieldWords(f.field) ?? f.file ?? f.field)
  if (file === null) return null
  return f.line === null ? iso(file) : t("gal.fileLine", { file: iso(file), line: f.line })
}

/** What to know about a template, in a tone: the pill of Bot settings is for one kind of word only. */
export const Tag = ({ tone, children }: { tone: "quiet" | "warn" | "danger"; children: ReactNode }) => (
  <span
    className={cn(
      "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-px text-[11.5px] font-medium",
      tone === "quiet" && "bg-[var(--surface-2)] text-[var(--ink-2)]",
      tone === "warn" && "bg-[var(--warn-soft)] text-[var(--ink)]",
      tone === "danger" && "bg-[var(--danger-soft)] text-[var(--danger)]",
    )}
  >
    {children}
  </span>
)

/** Taken down, not checked, how many warnings, or checked; the first that applies, then the warnings. */
export const Badges = ({
  status,
  warnings,
  checked = false,
}: {
  status: TemplateStatus
  warnings: number
  /** Says "Checked" too. */
  checked?: boolean
}) => {
  const badge = templateBadge(status)
  return (
    <>
      {badge === "blocked" ? (
        <Tag tone="danger">{t("gal.badge.blocked")}</Tag>
      ) : badge === "delisted" ? (
        <Tag tone="warn">{t("gal.badge.delisted")}</Tag>
      ) : badge === "not-checked" ? (
        <Tag tone="warn">{t("gal.badge.notChecked")}</Tag>
      ) : badge === "link-only" ? (
        <Tag tone="quiet">{t("gal.badge.linkOnly")}</Tag>
      ) : checked ? (
        <Tag tone="quiet">
          <Icon name="check" size={12} />
          {t("gal.badge.checked")}
        </Tag>
      ) : null}
      {warnings > 0 ? <Tag tone="warn">{t("gal.warnings", { count: warnings })}</Tag> : null}
    </>
  )
}

/** On a phone each link in the credit line is as tall as a finger. */
const creditLink =
  "rounded text-[var(--accent)] underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-[var(--accent)] max-md:inline-flex max-md:min-h-11 max-md:items-center"

const Author = ({ author }: { author: TemplateAuthor }) =>
  author.url ? (
    <Link
      href={author.url as never}
      target="_blank"
      rel="noopener noreferrer nofollow"
      dir="auto"
      className={creditLink}
    >
      <Shown text={author.name} />
    </Link>
  ) : (
    <span dir="auto">
      <Shown text={author.name} />
    </span>
  )

// ---- findings ------------------------------------------------------------------------------------------

/** What the scan found, in plain words, each with the way to its line. */
export const Findings = ({
  findings,
  go,
}: {
  findings: ReadonlyArray<TemplateFinding>
  go: ((place: TemplatePlace) => void) | null
}) => (
  <List label={t("gal.findings")}>
    {findings.map((f, i) => {
      const place = findingPlace(f)
      const where = whereWords(f)
      const words = (
        <>
          <Icon
            name={f.level === "error" ? "ban" : "info"}
            size={17}
            className={f.level === "error" ? "text-[var(--danger)]" : "text-[var(--warn)]"}
          />
          <Words title={<span className="font-medium">{ruleWords(f)}</span>} sub={where} />
        </>
      )
      return (
        <li key={i} data-finding={f.rule}>
          {go && place ? (
            <button
              type="button"
              className={cn(rowClass, focusRing, "transition-colors hover:bg-[var(--hover)]")}
              onClick={() => go(place)}
            >
              {words}
              <span className="shrink-0 text-[13px] text-[var(--accent)]">{t("story.show")}</span>
            </button>
          ) : (
            <div className={rowClass}>{words}</div>
          )}
        </li>
      )
    })}
  </List>
)

// ---- what it brings ------------------------------------------------------------------------------------

const names = (list: ReadonlyArray<{ readonly name: string }>) => (
  <span dir="auto">
    <Shown text={list.map((x) => x.name).join(", ")} />
  </span>
)

/** The rows of what a template holds; each opens its text in full. */
export const PackageRows = ({ pkg, go }: { pkg: BotTemplatePackage; go: (place: TemplatePlace) => void }) => {
  const recipe = pkg.soul.trim() !== "" || pkg.instructions.trim() !== ""
  const [first] = pkg.automations
  return (
    <List label={t("gal.youGet")}>
      <li>
        {recipe ? (
          <LinkRow
            icon="file"
            title={t("gal.recipe")}
            sub={t("gal.readAll")}
            onClick={() => go({ part: "recipe", file: null, line: null })}
          />
        ) : (
          <InfoRow icon="file" title={t("gal.recipe")} sub={t("gal.recipeEmpty")} />
        )}
      </li>
      {pkg.skills.length > 0 ? (
        <li>
          <LinkRow
            icon="bookmark"
            title={t("gal.skills", { count: pkg.skills.length })}
            sub={names(pkg.skills)}
            onClick={() => go({ part: "skill", file: null, line: null })}
          />
        </li>
      ) : null}
      {first ? (
        <li>
          <LinkRow
            icon="clock"
            title={t("gal.automations", { count: pkg.automations.length })}
            sub={
              pkg.automations.length === 1
                ? `${triggerWords(first.when)}. ${t("gal.addedPaused")}`
                : t("gal.addedPausedMany")
            }
            onClick={() => go({ part: "automations", file: null, line: null })}
          />
        </li>
      ) : null}
      {pkg.connect.length > 0 ? (
        <li>
          <InfoRow
            icon="link"
            title={t("gal.needs")}
            sub={pkg.connect.map((c, i) => (
              <span key={i} dir="auto" className="block">
                <Shown text={`${c.name}: ${c.why}`} />
              </span>
            ))}
          />
        </li>
      ) : null}
      {pkg.firstTask ? (
        <li>
          <InfoRow
            icon="send"
            title={t("gal.firstTask")}
            sub={
              <span dir="auto" className="block whitespace-pre-wrap [overflow-wrap:anywhere]">
                {pkg.firstTask.split("\n").map((line, i) => (
                  <span key={i} className="block">
                    <Shown text={line} />
                  </span>
                ))}
              </span>
            }
          />
        </li>
      ) : null}
      {pkg.licenseText ? (
        <li>
          <LinkRow
            icon="info"
            title={t("gal.licenceText")}
            sub={pkg.license ? <span dir="ltr">{pkg.license}</span> : undefined}
            onClick={() => go({ part: "license", file: null, line: null })}
          />
        </li>
      ) : null}
    </List>
  )
}

/** One page of text, in full: the recipe, the skills, the automations or the licence. */
export const ReadPage = ({
  pkg,
  place,
  titleRef,
  footer,
}: {
  pkg: BotTemplatePackage
  place: TemplatePlace
  titleRef: Ref<HTMLHeadingElement>
  footer?: ReactNode
}) => {
  const text = (label: string, value: string, here: boolean) => (
    <TextFile label={label} text={value} line={here ? place.line : null} />
  )
  const shell = (title: string, children: ReactNode) => (
    <Page footer={footer}>
      <PageHead titleRef={titleRef} title={title} lead={t("gal.asText")} />
      {children}
    </Page>
  )
  switch (place.part) {
    case "recipe":
      return shell(
        t("gal.recipe"),
        (["soul", "instructions"] as const)
          .filter((key) => pkg[key].trim() !== "")
          .map((key, i) => (
            <section key={key} className={cn("flex flex-col gap-2", i > 0 && "mt-6")}>
              <h4 className="text-sm font-semibold">{t(TEXT_NAMES[key])}</h4>
              {text(t(TEXT_NAMES[key]), pkg[key], place.file === key)}
            </section>
          )),
      )
    case "skill":
      return shell(
        t("gal.skills", { count: pkg.skills.length }),
        pkg.skills.map((skill, i) => (
          <section key={skill.name} aria-label={skill.name} className={cn("flex flex-col gap-3", i > 0 && "mt-7")}>
            <h4 className="text-sm font-semibold">
              <span dir="ltr">{skill.name}</span>
            </h4>
            {skill.files.map((file, n) => {
              const here = place.file === `${skill.name}/${file.path}`
              // The one asked for, else the first skill's first file.
              const asked = place.file === skill.name ? n === 0 : place.file === null ? i === 0 && n === 0 : here
              return (
                <FileSection key={file.path} path={file.path} open={asked}>
                  {text(file.path, file.text, here)}
                </FileSection>
              )
            })}
          </section>
        )),
      )
    case "automations":
      return shell(
        t("gal.automations", { count: pkg.automations.length }),
        <>
          <Note tone="info">{t("gal.addedPausedMany")}</Note>
          {pkg.automations.map((a, i) => (
            <section key={i} className="mt-5 flex flex-col gap-1.5">
              <h4 dir="auto" className="text-sm font-semibold">
                <Shown text={a.name} />
              </h4>
              <p className="text-[13px] text-[var(--muted)]">{triggerWords(a.when)}</p>
              {text(a.name, a.prompt, false)}
            </section>
          ))}
        </>,
      )
    case "license":
      return shell(t("gal.licenceText"), text(t("gal.licenceText"), pkg.licenseText ?? "", true))
  }
}

// ---- the preview ---------------------------------------------------------------------------------------

export const Preview = ({
  template,
  changed,
  go,
  use,
  back,
  titleRef,
}: {
  template: TemplatePreview
  /** It isn't what was shown before: say so. */
  changed: boolean
  go: (place: TemplatePlace) => void
  use: () => void
  back: () => void
  titleRef: Ref<HTMLHeadingElement>
}) => {
  const { package: pkg, status, findings } = template
  const mayCreate = useSessionState().store.myServer.canCreateBots
  const usable = canUseTemplate(template) && mayCreate
  const warnings = templateWarnings(findings).length
  return (
    <Page
      footer={
        <>
          <Button variant="primary" className="max-md:h-11 max-md:flex-1" disabled={!usable} onClick={use}>
            {t("gal.use")}
          </Button>
          <Button className="max-md:h-11" onClick={back}>
            {t("common.back")}
          </Button>
        </>
      }
    >
      <div className="mb-3 flex items-center gap-3">
        <Avatar
          name={pkg.name}
          color="#4f46e5"
          bot
          size={52}
          photo={pkg.photo ? `data:${pkg.photo.mediaType};base64,${pkg.photo.data}` : null}
        />
        <div className="min-w-0 flex-1">
          <h3
            ref={titleRef}
            tabIndex={-1}
            className="text-[17px] leading-snug font-semibold outline-none [overflow-wrap:anywhere]"
          >
            <span dir="auto">
              <Shown text={pkg.name} />
            </span>
          </h3>
          <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-[var(--muted)]">
            {pkg.author ? (
              <>
                <span>
                  {t("gal.by")} <Author author={pkg.author} />
                </span>
                <span aria-hidden="true">·</span>
              </>
            ) : null}
            <span>{pkg.license ? t("gal.licence", { name: iso(pkg.license) }) : t("gal.noLicence")}</span>
            <span aria-hidden="true">·</span>
            {template.url ? (
              <Link
                href={template.url as never}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className={creditLink}
              >
                {originWords(status)}
              </Link>
            ) : (
              <span>{originWords(status)}</span>
            )}
          </p>
        </div>
      </div>
      <p dir="auto" className="mb-2.5 text-sm [overflow-wrap:anywhere]">
        <Shown text={pkg.description} />
      </p>
      <div className="mb-3 flex flex-wrap gap-1.5">
        <Badges status={status} warnings={warnings} checked />
        <Tag tone="quiet">{categoryWords(pkg.category)}</Tag>
      </div>
      {changed ? (
        <div className="mb-2.5">
          <Note tone="info">{t("gal.changed")}</Note>
        </div>
      ) : null}
      <Note>
        {status.blocked !== null
          ? t("gal.takenDown")
          : status.origin === "nawah"
            ? t("gal.readNawah")
            : t(!status.checked ? "gal.readNotChecked" : warnings > 0 ? "gal.readWarnings" : "gal.readFirst")}
      </Note>
      {mayCreate ? null : (
        <div className="mt-2.5">
          <Note tone="info">{t("gal.mayNotCreate")}</Note>
        </div>
      )}
      {findings.length > 0 ? (
        <>
          <Heading>{t("gal.findings")}</Heading>
          <Findings findings={findings} go={go} />
        </>
      ) : null}
      <Heading>{t("gal.youGet")}</Heading>
      <PackageRows pkg={pkg} go={go} />
      <Heading>{t("gal.notIncluded")}</Heading>
      <p className="text-[13px] text-[var(--muted)]">{t("gal.notIncludedHint")}</p>
    </Page>
  )
}
