import { colorFor } from "@nawah/ui/names"
import { type ReactNode, useEffect, useRef, useState } from "react"
import {
  Badge,
  BotTag,
  Button,
  Capsule,
  Check,
  Chip,
  Choice,
  Confirm,
  ContextMenu,
  Empty,
  Failed,
  Field,
  Icon,
  IconButton,
  Menu,
  type MenuItem,
  PageHeader,
  Photo,
  Row,
  RowGroup,
  SearchPill,
  Section,
  Segmented,
  Select,
  Sheet,
  SkeletonRows,
  Switch,
  useToast,
} from "../index.ts"
import { isDark, setLanguage, setTheme } from "./setTheme"
import { tr } from "./words.ts"

const messageItems = (): ReadonlyArray<MenuItem> => [
  { value: "reply", label: tr("Reply", "رد"), icon: "reply", shortcut: "R" },
  { value: "thread", label: tr("Reply in Thread", "رد في سلسلة"), icon: "thread", shortcut: "T" },
  { value: "copy", label: tr("Copy", "نسخ"), icon: "copy", shortcut: "C" },
  {
    value: "mute",
    label: tr("Mute", "كتم"),
    icon: "bellOff",
    children: [
      { value: "hour", label: tr("For 1 hour", "لمدة ساعة") },
      { value: "day", label: tr("Until tomorrow", "حتى الغد") },
      { value: "always", label: tr("Until I turn it on", "حتى أشغّلها") },
    ],
  },
  { value: "delete", label: tr("Delete", "حذف"), icon: "trash", danger: true, separated: true, shortcut: "⌫" },
]

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="m-0 px-1 text-title font-bold">{title}</h2>
      {children}
    </section>
  )
}
const Line = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-3">{children}</div>
)

function Overlays() {
  const toast = useToast()
  const opener = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<"" | "card" | "field" | "long" | "beside" | "full" | "confirm">("")
  const [step, setStep] = useState(0)
  const [last, setLast] = useState("—")
  const [name, setName] = useState("")
  const [find, setFind] = useState("")
  const [here, setHere] = useState(true)
  const close = () => setOpen("")
  return (
    <Part title={tr("Sheets, menus and notices", "النوافذ والقوائم والتنبيهات")}>
      <Line>
        <Button onClick={() => setOpen("card")}>{tr("Sheet", "نافذة")}</Button>
        <Button ref={opener} onClick={() => setOpen("beside")}>
          {tr("Sheet beside its button", "نافذة بجانب زرها")}
        </Button>
        <Button onClick={() => setOpen("field")}>{tr("Sheet with a field", "نافذة فيها حقل")}</Button>
        <Button onClick={() => setOpen("long")}>{tr("Long sheet", "نافذة طويلة")}</Button>
        <Button onClick={() => setOpen("full")}>{tr("Full sheet", "نافذة كاملة")}</Button>
        <Button onClick={() => setOpen("confirm")}>{tr("Ask first", "اسأل أولًا")}</Button>
      </Line>
      <Line>
        <Menu
          label={tr("Message", "الرسالة")}
          items={messageItems()}
          onPick={setLast}
          // A pick says its name after this: "closed" means nothing was picked.
          onOpenChange={(open) => open || setLast(tr("closed", "أُغلقت"))}
          trigger={<Button>{tr("Menu", "قائمة")}</Button>}
        />
        <Menu
          label={tr("More actions", "إجراءات أخرى")}
          items={messageItems()}
          onPick={setLast}
          trigger={<IconButton label={tr("More", "المزيد")} icon="more" />}
        />
        <Button onClick={() => toast(tr("Copied", "نُسخ"))}>{tr("Notice", "تنبيه")}</Button>
        {here ? (
          <Button
            onClick={() => {
              setHere(false)
              toast.undo(tr("Folder deleted", "حُذف المجلد"), {
                commit: () => setLast("committed"),
                undo: () => setHere(true),
              })
            }}
          >
            {tr("Delete with Undo", "حذف مع تراجع")}
          </Button>
        ) : null}
      </Line>
      <ContextMenu lift label={tr("Message", "الرسالة")} items={messageItems()} onPick={setLast}>
        <button
          type="button"
          className="w-full rounded-bubble bg-bubble px-4 py-3 text-start text-body text-bubble-ink"
        >
          {tr(
            "Right click me, press me long, or press the Menu key.",
            "انقر بالزر الأيمن أو اضغط مطولًا أو اضغط مفتاح القائمة.",
          )}
        </button>
      </ContextMenu>
      <p className="m-0 px-1 text-meta text-muted" data-last={last}>
        {tr("Last pick", "آخر اختيار")}: {last}
      </p>

      <Sheet
        label={tr("New Group", "مجموعة جديدة")}
        title={step === 0 ? tr("New Group", "مجموعة جديدة") : tr("Add people", "إضافة أشخاص")}
        open={open === "card"}
        onCancel={close}
        sizeKey={String(step)}
        {...(step === 1 ? { onBack: () => setStep(0) } : {})}
        foot={
          <Button
            variant="main"
            wide
            onClick={() => {
              if (step === 0) return setStep(1)
              setStep(0)
              close()
            }}
          >
            {step === 0 ? tr("Next", "التالي") : tr("Create", "إنشاء")}
          </Button>
        }
      >
        <div className="flex flex-col gap-3 px-3 pb-2">
          {step === 0 ? (
            <Field
              label={tr("Name", "الاسم")}
              placeholder={tr("Hiking Friends", "أصدقاء المشي")}
              value={name}
              onChange={setName}
            />
          ) : (
            <People />
          )}
        </div>
      </Sheet>
      <Sheet
        label={tr("Who can message me", "من يراسلني")}
        title={tr("Who can message me", "من يراسلني")}
        open={open === "beside"}
        onCancel={close}
        anchor={opener}
      >
        <div className="px-3 pb-3">
          <Who />
        </div>
      </Sheet>
      <Sheet
        label={tr("Find people", "ابحث عن أشخاص")}
        title={tr("Find people", "ابحث عن أشخاص")}
        open={open === "field"}
        onCancel={close}
      >
        <div className="flex flex-col gap-3 px-3 pb-3">
          <SearchPill label={tr("Name or handle", "الاسم أو المعرّف")} value={find} onChange={setFind} autoFocus />
          <People />
        </div>
      </Sheet>
      <Sheet
        label={tr("All icons", "كل الأيقونات")}
        title={tr("A long list", "قائمة طويلة")}
        open={open === "long"}
        onCancel={close}
      >
        <div className="px-3 pb-3">
          <RowGroup>
            {Array.from({ length: 40 }, (_, i) => (
              <Row key={i} label={`${tr("Row", "صف")} ${i + 1}`} flat onClick={close} />
            ))}
          </RowGroup>
        </div>
      </Sheet>
      <Sheet
        label={tr("A page", "صفحة")}
        title={tr("A page of its own", "صفحة مستقلة")}
        open={open === "full"}
        onCancel={close}
        full
      >
        <div className="px-3">
          <Settings />
        </div>
      </Sheet>
      <Confirm
        open={open === "confirm"}
        onClose={close}
        title={tr("Delete this Group?", "حذف هذه المجموعة؟")}
        text={tr(
          "Its Rooms and messages are gone for everyone. This can't be undone.",
          "تُحذف غرفها ورسائلها لدى الجميع. لا يمكن التراجع عن هذا.",
        )}
        action={tr("Delete Group", "حذف المجموعة")}
        onConfirm={() => setLast("deleted")}
      />
    </Part>
  )
}

const people = () => [
  { id: "hussein", name: tr("Hussein Al-Hakim", "حسين الحكيم") },
  { id: "zahraa", name: tr("Zahraa Ali", "زهراء علي") },
  { id: "omar", name: tr("Omar Haddad", "عمر حداد") },
]

function People() {
  const [picked, setPicked] = useState<ReadonlyArray<string>>(["zahraa"])
  return (
    <RowGroup label={tr("People", "الأشخاص")}>
      {people().map((p) => (
        <Row
          key={p.id}
          lead={<Photo name={p.name} color={colorFor(p.id)} size={36} />}
          label={p.name}
          check={picked.includes(p.id)}
          onToggle={(on) => setPicked(on ? [...picked, p.id] : picked.filter((x) => x !== p.id))}
        />
      ))}
    </RowGroup>
  )
}

function Who() {
  const [who, setWho] = useState<"all" | "contacts" | "none">("contacts")
  return (
    <Choice
      label={tr("Who can message me", "من يراسلني")}
      value={who}
      onPick={setWho}
      options={[
        { value: "all", label: tr("Everyone", "الجميع"), sub: tr("Anyone on this server", "كل من على هذا الخادم") },
        { value: "contacts", label: tr("My contacts", "جهات اتصالي") },
        { value: "none", label: tr("No one", "لا أحد") },
      ]}
    />
  )
}

function Settings() {
  const [push, setPush] = useState(true)
  const [hide, setHide] = useState(false)
  const nothing = () => {}
  return (
    <>
      <Section title={tr("Notifications", "الإشعارات")} hint={tr("Only on this device.", "على هذا الجهاز فقط.")}>
        <RowGroup>
          <Row icon="bell" label={tr("Notifications", "الإشعارات")} on={push} onToggle={setPush} />
          <Row
            icon="eye"
            label={tr("Hide the text of messages on the lock screen", "إخفاء نص الرسائل على شاشة القفل")}
            sub={tr("You see who wrote, not what", "ترى من كتب، لا ما كتب")}
            on={hide}
            onToggle={setHide}
            error={hide ? tr("This didn't save. Nothing changed.", "لم يُحفظ هذا. لم يتغير شيء.") : ""}
            onRetry={() => setHide(false)}
          />
          <Row icon="clock" label={tr("Do not disturb", "عدم الإزعاج")} on={false} onToggle={nothing} disabled />
        </RowGroup>
      </Section>
      <Section title={tr("This app", "هذا التطبيق")}>
        <RowGroup>
          <Row
            icon="sun"
            label={tr("Theme", "المظهر")}
            value={tr("Classic · System", "كلاسيكي · النظام")}
            onClick={nothing}
          />
          <Row
            icon="globe"
            label={tr("Language", "اللغة")}
            value={tr("English", "العربية")}
            current
            onClick={nothing}
          />
          <Row
            icon="folder"
            label={tr("A long name that needs more than one line to be read", "اسم طويل يحتاج أكثر من سطر ليُقرأ كاملًا")}
            value={tr("A long value that is cut only when nothing else gives", "قيمة طويلة تُقص حين لا يبقى مكان")}
            onClick={nothing}
          />
          <Row icon="info" label={tr("Version", "الإصدار")} value="0.4.2" />
        </RowGroup>
      </Section>
      <Section title={tr("Members", "الأعضاء")}>
        <RowGroup>
          <Row
            lead={<Photo name={tr("Atlas", "أطلس")} color="var(--bot-soft)" emoji="🐱" size={36} />}
            label={tr("Atlas", "أطلس")}
            tag={<BotTag />}
            sub={tr("Runs on Sami's laptop", "يعمل على حاسوب سامي")}
            onClick={nothing}
          />
          <Row
            lead={<Photo name="Omar" color={colorFor("omar")} size={36} />}
            label={tr("Omar Haddad", "عمر حداد")}
            end={<Button onClick={nothing}>{tr("Unblock", "إلغاء الحظر")}</Button>}
          />
          <Row
            lead={<Photo name="Zahraa Ali" color={colorFor("zahraa")} size={36} />}
            label={tr("Zahraa Ali", "زهراء علي")}
            value={tr("Admin", "مشرف")}
            onClick={nothing}
            end={<IconButton label={tr("Options for Zahraa Ali", "خيارات زهراء علي")} icon="more" />}
          />
          <Row icon="plus" label={tr("Add people", "إضافة أشخاص")} tone="accent" onClick={nothing} />
          <Row icon="logout" label={tr("Leave Group", "مغادرة المجموعة")} tone="danger" flat onClick={nothing} />
        </RowGroup>
      </Section>
    </>
  )
}

function Fields() {
  const [name, setName] = useState(tr("Sami Nasser", "سامي ناصر"))
  const [handle, setHandle] = useState("sami!")
  const [about, setAbout] = useState("")
  const [q, setQ] = useState("")
  const [q2, setQ2] = useState(tr("Release", "إصدار"))
  const [size, setSize] = useState<"all" | "mentions" | "none">("mentions")
  const [tab, setTab] = useState<"members" | "rooms">("members")
  const [clear, setClear] = useState("week")
  const [tick, setTick] = useState(true)
  const [on, setOn] = useState(true)
  const [folder, setFolder] = useState("all")
  return (
    <Part title={tr("Typing and choosing", "الكتابة والاختيار")}>
      <Field label={tr("Name", "الاسم")} value={name} onChange={setName} />
      <Field
        label={tr("Handle", "المعرّف")}
        value={handle}
        onChange={setHandle}
        error={/^\w*$/.test(handle) ? null : tr("Letters, numbers and _ only.", "حروف وأرقام و _ فقط.")}
        hint={tr("People find you by it.", "يجدك الناس به.")}
      />
      <Field
        label={tr("About", "نبذة")}
        rows={3}
        value={about}
        onChange={setAbout}
        placeholder={tr("A few words about you", "كلمات قليلة عنك")}
        hint={tr("Everyone can read it.", "يقرؤها الجميع.")}
      />
      <Field label={tr("Server", "الخادم")} value="chat.example" onChange={() => {}} disabled />
      <SearchPill
        label={tr("Search", "بحث")}
        value={q}
        onChange={setQ}
        trailing={<IconButton label={tr("Filter", "تصفية")} icon="filter" />}
      />
      <SearchPill label={tr("Search in this chat", "بحث في هذه المحادثة")} value={q2} onChange={setQ2} />
      <Segmented
        label={tr("Notify me about", "أشعرني بـ")}
        value={size}
        onPick={setSize}
        options={[
          { value: "all", label: tr("All", "الكل") },
          { value: "mentions", label: tr("Mentions", "الإشارات") },
          { value: "none", label: tr("Nothing", "لا شيء") },
        ]}
      />
      <div className="flex flex-col gap-2">
        <Segmented
          tabs
          label={tr("Group", "المجموعة")}
          value={tab}
          onPick={setTab}
          options={[
            { value: "members", label: tr("Members", "الأعضاء"), icon: "users", count: 6 },
            { value: "rooms", label: tr("Rooms", "الغرف"), icon: "hash" },
          ]}
        />
        <p role="tabpanel" className="m-0 px-3 text-sub text-muted">
          {tab === "members" ? tr("6 Members", "٦ أعضاء") : tr("4 Rooms", "٤ غرف")}
        </p>
      </div>
      <Select
        label={tr("Clear after", "امسح بعد")}
        value={clear}
        onPick={setClear}
        options={[
          { value: "never", label: tr("Never", "أبدًا") },
          { value: "hour", label: tr("1 hour", "ساعة") },
          { value: "week", label: tr("This week", "هذا الأسبوع") },
        ]}
      />
      <Who />
      <Line>
        <Check label={tr("Tell the Members", "أخبر الأعضاء")} checked={tick} onToggle={setTick} />
        <Check label={tr("Off", "متوقف")} checked={false} onToggle={() => {}} disabled />
        <Switch label={tr("Sounds", "الأصوات")} checked={on} onCheckedChange={setOn} />
        <Switch label={tr("Sounds, off", "الأصوات، متوقفة")} checked={false} onCheckedChange={() => {}} />
        <Switch label={tr("Do not disturb", "عدم الإزعاج")} tone="danger" checked onCheckedChange={() => {}} />
      </Line>
      <div role="group" aria-label={tr("Folders", "المجلدات")} className="flex gap-1 overflow-x-auto">
        <Chip label={tr("All chats", "كل المحادثات")} on={folder === "all"} onClick={() => setFolder("all")} />
        <Chip
          label={tr("Work", "العمل")}
          count={6}
          countLabel={tr("6 unread", "٦ غير مقروءة")}
          on={folder === "work"}
          onClick={() => setFolder("work")}
        />
        <Chip
          label={tr("Family", "العائلة")}
          icon="users"
          on={folder === "family"}
          onClick={() => setFolder("family")}
        />
      </div>
    </Part>
  )
}

function Marks() {
  return (
    <Part title={tr("Photos and marks", "الصور والعلامات")}>
      <Line>
        <Photo name="Hussein Al-Hakim" color={colorFor("hussein")} presence="online" />
        <Photo name="Omar Haddad" color={colorFor("omar")} presence="away" />
        <Photo name="Zahraa Ali" color={colorFor("zahraa")} presence="dnd" />
        <Photo name="Studio Team" color={colorFor("studio")} kind="group" />
        <Photo name="Coder" color={colorFor("coder")} kind="bot" ring="var(--accent)" />
        <Photo name="Atlas" color="var(--bot-soft)" kind="bot" emoji="🐱" />
      </Line>
      <Line>
        <Photo name="Hussein Al-Hakim" color={colorFor("hussein")} ring="new" alt={tr("New story", "قصة جديدة")} />
        <Photo name="Mama" color={colorFor("mama")} ring="seen" alt={tr("Seen story", "قصة شوهدت")} />
        <Photo name="Sami Nasser" color={colorFor("sami")} size={28} />
        <Photo name="Sami Nasser" color={colorFor("sami")} size={36} />
        <Photo name="Sami Nasser" color={colorFor("sami")} size={96} presence="online" />
      </Line>
      <Line>
        <Badge count={4} label={tr("4 unread", "٤ غير مقروءة")} />
        <Badge count={1280} label={tr("1280 unread", "١٢٨٠ غير مقروءة")} />
        <Badge mention label={tr("You are mentioned", "أُشير إليك")} />
        <Badge mention count={4} label={tr("4 unread, you are mentioned", "٤ غير مقروءة، وأُشير إليك")} />
        <Badge tone="muted" count={7} label={tr("7 unread, muted", "٧ غير مقروءة، مكتومة")} />
        <BotTag />
      </Line>
      <Capsule
        start={<IconButton label={tr("Back", "رجوع")} icon="back" />}
        photo={<Photo name="Atlas" color="var(--bot-soft)" emoji="🐱" size={36} presence="online" />}
        title={tr("Atlas", "أطلس")}
        tag={<BotTag />}
        sub={tr("Online", "متصل")}
        onOpen={() => {}}
        openLabel={tr("Details", "التفاصيل")}
        end={
          <>
            <IconButton label={tr("Search in this chat", "بحث في هذه المحادثة")} icon="search" />
            <IconButton label={tr("More", "المزيد")} icon="more" />
          </>
        }
        below={
          <div className="flex min-h-hit items-center gap-2 px-4 text-meta">
            <Icon name="pin" size={16} />
            <b className="text-accent-text">{tr("Pinned", "مثبّتة")}</b>
            <span className="min-w-0 flex-1 truncate">{tr("The demo is on Sunday", "العرض يوم الأحد")}</span>
          </div>
        }
      />
    </Part>
  )
}

/** Every component in every state. */
export function KitPage() {
  const [dark, setDark] = useState(false)
  // The root takes its theme as it mounts.
  useEffect(() => setDark(isDark()), [])
  const [busy, setBusy] = useState(false)
  const flip = () => {
    setTheme(dark ? "light" : "dark")
    setDark(!dark)
  }
  return (
    <div
      className="h-dvh overflow-y-auto text-body text-ink"
      style={{ background: "var(--wallpaper, var(--surface-2))" }}
    >
      <main className="mx-auto flex max-w-column flex-col gap-6 bg-pane px-3 pb-24">
        <PageHeader
          title="Kit"
          end={
            <>
              <Button variant="ghost" onClick={() => setLanguage(tr("ar", "en") as "ar" | "en")}>
                <span lang={tr("ar", "en")}>{tr("العربية", "English")}</span>
              </Button>
              <IconButton
                label={dark ? tr("Light", "فاتح") : tr("Dark", "داكن")}
                icon={dark ? "sun" : "moon"}
                onClick={flip}
              />
            </>
          }
        />
        <Part title={tr("Buttons", "الأزرار")}>
          <Line>
            <Button variant="main">{tr("Main", "رئيسي")}</Button>
            <Button>{tr("Plain", "عادي")}</Button>
            <Button variant="danger">{tr("Danger", "خطر")}</Button>
            <Button variant="ghost">{tr("Ghost", "شفاف")}</Button>
            <Button variant="main" disabled>
              {tr("Disabled", "معطّل")}
            </Button>
            <Button variant="main" busy={busy} onClick={() => setBusy(true)}>
              {busy ? tr("Saving…", "جارٍ الحفظ…") : tr("Save", "حفظ")}
            </Button>
            <IconButton label={tr("Search the kit", "ابحث في المكوّنات")} icon="search" />
          </Line>
          <Button variant="main" wide>
            <Icon name="plus" size={20} />
            {tr("New chat", "محادثة جديدة")}
          </Button>
        </Part>
        <Overlays />
        <Settings />
        <Fields />
        <Marks />
        <Part title={tr("Nothing, waiting, failed", "فارغ وانتظار وفشل")}>
          <RowGroup>
            <Empty
              icon="chat"
              title={tr("No chats yet", "لا محادثات بعد")}
              text={tr("Your chats and Groups show here.", "تظهر هنا محادثاتك ومجموعاتك.")}
              action={<Button variant="main">{tr("Start a chat", "ابدأ محادثة")}</Button>}
            />
          </RowGroup>
          <RowGroup>
            <SkeletonRows photo rows={3} label={tr("Loading the chats", "جارٍ تحميل المحادثات")} />
          </RowGroup>
          <RowGroup>
            <SkeletonRows rows={2} />
          </RowGroup>
          <RowGroup>
            <Failed onRetry={() => {}} />
          </RowGroup>
        </Part>
      </main>
    </div>
  )
}
