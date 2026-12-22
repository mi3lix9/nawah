// The server's logo and name on the signed-out screens, as its owner set them; Nawah's mark on a server that sets none.
import type { ServerInfo } from "@nawah/contracts"
import { type ReactNode, useState } from "react"
import { t } from "../../i18n.ts"
import { Avatar } from "../../ui/index.ts"

/** The story-card frame: full screen on a phone, a centred 9:16-ish card on desktop. */
export const frame =
  "flex w-full flex-col bg-[var(--bg)] md:max-w-[420px] md:rounded-2xl md:border md:border-[var(--rule)] md:shadow-[var(--shadow)]"

/** The server's name for a sentence: "Join Acme", or "Join this server" when it has none. */
export const serverName = (info: ServerInfo) => info.name ?? t("auth.thisServer")

const Logo = ({ url, size, fallback }: { url: string; size: number; fallback: ReactNode }) => {
  const [broken, setBroken] = useState(false)
  return broken ? (
    fallback
  ) : (
    <img
      src={url}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-xl object-contain"
      style={{ width: size, height: size }}
      onError={() => setBroken(true)}
    />
  )
}

/** Beside Back or on the story: a small logo and the name. */
export const ServerMark = ({ info }: { info: ServerInfo }) => {
  const nawah = <img src="/favicon.svg" alt="Nawah" width={28} height={28} className="h-7 w-7" />
  return (
    <span className="flex min-w-0 items-center gap-2">
      {info.rules.logoUrl ? <Logo url={info.rules.logoUrl} size={28} fallback={nawah} /> : nawah}
      {info.name ? (
        <span dir="auto" className="truncate text-sm font-semibold">
          {info.name}
        </span>
      ) : null}
    </span>
  )
}

/** Above a workspace's title: its logo, or its initials on the accent. */
export const ServerTile = ({ info }: { info: ServerInfo }) => {
  const initials = <Avatar name={info.name ?? "Nawah"} color="var(--accent)" shape="square" size={56} />
  return info.rules.logoUrl ? <Logo url={info.rules.logoUrl} size={56} fallback={initials} /> : initials
}
