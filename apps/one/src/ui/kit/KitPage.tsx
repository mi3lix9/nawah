import { colorFor } from "@nawah/ui/names"
import { useState, type ReactNode } from "react"
import {
  AlertDialog,
  Avatar,
  Badge,
  BotBadge,
  BottomSheet,
  Button,
  Card,
  Checkbox,
  ContextMenu,
  Icon,
  IconButton,
  Input,
  Label,
  Menu,
  Popover,
  Select,
  Separator,
  Sheet,
  Skeleton,
  StatusDot,
  Switch,
  Tabs,
  Textarea,
  ToastHost,
  Tooltip,
  useToast,
  type MenuItem,
} from "../index.ts"
import { setTheme } from "./setTheme"

const items: ReadonlyArray<MenuItem> = [
  { value: "reply", label: "Reply", icon: "reply" },
  { value: "thread", label: "Reply in thread", icon: "thread" },
  { value: "copy", label: "Copy text", icon: "copy" },
  { value: "edit", label: "Edit", icon: "edit", separated: true },
  { value: "delete", label: "Delete", icon: "trash", danger: true },
]

const icons = [
  "back",
  "plus",
  "compose",
  "hash",
  "chat",
  "inbox",
  "bell",
  "user",
  "more",
  "close",
  "send",
  "reply",
  "thread",
  "smile",
  "edit",
  "trash",
  "check",
  "copy",
  "bot",
  "search",
  "gear",
  "lock",
  "link",
  "sun",
  "moon",
  "users",
  "logout",
  "camera",
  "image",
] as const

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="m-0 text-xs font-semibold tracking-wide text-[var(--muted)] uppercase">{title}</h2>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </section>
  )
}

function Kit() {
  const toast = useToast()
  const [dark, setDark] = useState(false)
  const [sheet, setSheet] = useState<"" | "card" | "full" | "bottom" | "alert">("")
  const [checked, setChecked] = useState(true)
  const [on, setOn] = useState(true)
  const [dnd, setDnd] = useState(false)
  const [pick, setPick] = useState("week")
  const [tab, setTab] = useState("members")
  const [last, setLast] = useState("—")
  const picked = (v: string) => setLast(v)

  return (
    <div className="h-dvh overflow-y-auto">
      <main className="mx-auto flex max-w-4xl flex-col gap-8 p-6 pt-[calc(24px+env(safe-area-inset-top))] text-[var(--ink)]">
        <header className="flex items-center justify-between gap-3">
          <h1 className="m-0 text-2xl font-semibold">Kit</h1>
          <Button
            onClick={() => {
              setTheme(dark ? "light" : "dark")
              setDark(!dark)
            }}
          >
            <Icon name={dark ? "sun" : "moon"} size={16} />
            {dark ? "Light" : "Dark"}
          </Button>
        </header>

        <Section title="Button">
          <Button variant="primary">Primary</Button>
          <Button>Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button variant="warn">Warn</Button>
          <Button variant="primary" disabled>
            Disabled
          </Button>
          <Button variant="primary">
            <Icon name="plus" size={16} />
            With icon
          </Button>
          <IconButton label="More" icon="more" />
          <IconButton label="Search" icon="search" />
        </Section>

        <Section title="Input · Textarea · Label">
          <div className="flex w-72 flex-col gap-2">
            <Label htmlFor="kit-name">Name</Label>
            <Input id="kit-name" placeholder="Your name" />
          </div>
          <div className="flex w-72 flex-col gap-2">
            <Label htmlFor="kit-bad">Invalid</Label>
            <Input id="kit-bad" aria-invalid defaultValue="taken" />
          </div>
          <Input className="w-72" disabled placeholder="Disabled" />
          <Textarea className="w-72" rows={3} placeholder="Write a message" />
        </Section>

        <Section title="Select · Checkbox · Switch">
          <div className="w-56">
            <Select
              label="Clear after"
              value={pick}
              onPick={setPick}
              options={[
                { value: "never", label: "Never" },
                { value: "hour", label: "1 hour" },
                { value: "today", label: "Today" },
                { value: "week", label: "This week" },
              ]}
            />
          </div>
          <Checkbox label="Notify me" checked={checked} onToggle={setChecked} />
          <Checkbox label="Disabled" checked={false} onToggle={() => {}} disabled />
          <Switch label="Sounds" checked={on} onCheckedChange={setOn} />
          <Switch label="Do not disturb" tone="danger" checked={dnd} onCheckedChange={setDnd} />
        </Section>

        <Section title="Avatar · StatusDot · Badge · BotBadge">
          <Avatar name="Sara Ali" color={colorFor("sara")} dot="online" />
          <Avatar name="Omar" color={colorFor("omar")} dot="away" />
          <Avatar name="Lina Haddad" color={colorFor("lina")} dot="dnd" size={48} />
          <Avatar name="Design" color={colorFor("design")} shape="square" />
          <Avatar name="Helper" color={colorFor("helper")} bot ring="working" />
          <Avatar name="Party" color={colorFor("party")} emoji="🎉" />
          <Avatar name="Tiny" color={colorFor("tiny")} size={24} />
          <StatusDot dot="online" />
          <StatusDot dot="needs-you" />
          <StatusDot dot="working" />
          <Badge count={3} label="3 unread" />
          <Badge count={128} label="128 unread" />
          <Badge tone="muted" count={2} label="2 unread, muted" />
          <Badge tone="mention" label="Mentioned" />
          <BotBadge />
        </Section>

        <Section title="Tabs">
          <div className="flex w-96 max-w-full flex-col gap-3">
            <Tabs
              label="Group tabs"
              value={tab}
              onValueChange={setTab}
              className="w-full"
              tabs={[
                { value: "members", label: "Members", icon: "users", count: 6 },
                { value: "rooms", label: "Rooms", icon: "hash" },
                { value: "bots", label: "Bots", icon: "bot" },
              ]}
            />
            <p role="tabpanel" className="m-0 text-sm text-[var(--muted)]">
              {tab === "members" ? "6 members" : tab === "rooms" ? "4 rooms" : "2 Bots"}
            </p>
          </div>
        </Section>

        <Section title="Card · Separator · Skeleton">
          <Card className="w-80">
            <div className="flex items-center gap-3">
              <Avatar name="Sara Ali" color={colorFor("sara")} />
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium">Sara Ali</span>
                <span className="truncate text-xs text-[var(--muted)]">@sara</span>
              </div>
            </div>
            <Separator />
            <p className="m-0 text-sm text-[var(--ink-2)]">A card with a rule between its parts.</p>
          </Card>
          <div className="flex w-64 items-center gap-3">
            <Skeleton className="h-10 w-10 rounded-full" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
          <div className="flex h-10 items-center gap-3 text-sm">
            A <Separator orientation="vertical" /> B
          </div>
        </Section>

        <Section title={`Overlays · last pick: ${last}`}>
          <Button onClick={() => setSheet("card")}>Dialog</Button>
          <Button onClick={() => setSheet("full")}>Full dialog</Button>
          <Button onClick={() => setSheet("bottom")}>Bottom sheet</Button>
          <Button variant="danger" onClick={() => setSheet("alert")}>
            Alert dialog
          </Button>
          <Menu label="Message actions" items={items} onPick={picked} trigger={<Button>Menu</Button>} />
          <Menu label="More" items={items} onPick={picked} trigger={<IconButton label="More actions" icon="more" />} />
          <ContextMenu label="Message actions" items={items} onPick={picked}>
            <div className="rounded-lg border border-dashed border-[var(--rule-strong)] px-4 py-3 text-sm text-[var(--muted)]">
              Right-click or long-press me
            </div>
          </ContextMenu>
          <Popover label="Details" trigger={<Button>Popover</Button>}>
            <p className="m-0 font-medium">Popover</p>
            <p className="m-0 mt-1 text-[var(--muted)]">Anchored to its trigger.</p>
          </Popover>
          <Tooltip label="Start a new chat">
            <Button>Tooltip</Button>
          </Tooltip>
          <Button onClick={() => toast("Copied to clipboard")}>Toast</Button>
        </Section>

        <Section title="Icon">
          {icons.map((n) => (
            <span key={n} className="flex text-[var(--ink-2)]">
              <Icon name={n} size={20} />
            </span>
          ))}
        </Section>

        <Sheet
          label="New chat"
          open={sheet === "card" || sheet === "full"}
          full={sheet === "full"}
          onCancel={() => setSheet("")}
        >
          <div className="flex flex-col gap-4 p-5">
            <div className="flex items-center justify-between">
              <h2 className="m-0 text-lg font-semibold">New chat</h2>
              <IconButton label="Close" icon="close" onClick={() => setSheet("")} />
            </div>
            <Input placeholder="Search people" />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setSheet("")}>Cancel</Button>
              <Button variant="primary" onClick={() => setSheet("")}>
                Start
              </Button>
            </div>
          </div>
        </Sheet>
        <BottomSheet label="Status" open={sheet === "bottom"} onOpenChange={(o) => setSheet(o ? "bottom" : "")}>
          <div className="flex flex-col gap-3">
            <h2 className="m-0 text-lg font-semibold">Status</h2>
            <p className="m-0 text-sm text-[var(--muted)]">A bottom sheet on every width.</p>
            <Button variant="primary" onClick={() => setSheet("")}>
              Done
            </Button>
          </div>
        </BottomSheet>
        <AlertDialog
          open={sheet === "alert"}
          onOpenChange={(o) => setSheet(o ? "alert" : "")}
          title="Delete message?"
          description="It is removed for everyone in this chat."
          cancelLabel="Cancel"
          confirmLabel="Delete"
          danger
          onConfirm={() => setLast("deleted")}
        />
      </main>
    </div>
  )
}

/** Every kit component in every state, for checking the port against the old web. */
export function KitPage() {
  return (
    <ToastHost>
      <Kit />
    </ToastHost>
  )
}
