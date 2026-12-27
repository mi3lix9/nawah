import type { ChannelPreview } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { Button } from "../../ui/index.ts"
import { ChannelAvatar } from "../shell/avatars.tsx"
import { subscribersLabel } from "./data.ts"

/** A Channel I'm not in: what it is, Join, and a look at its posts first. */
export const PreviewCard = ({
  p,
  onJoin,
  onLook,
}: {
  p: ChannelPreview
  /** null: I'm in it already. */
  onJoin: (() => void) | null
  /** null: a private one shows its posts only to those who join. */
  onLook: (() => void) | null
}) => (
  <div data-channel-preview="" className="flex flex-col items-center gap-2 p-4 text-center">
    <ChannelAvatar channel={p.channel} size={72} />
    <h3 dir="auto" className="m-0 max-w-full text-center text-title leading-tight font-bold wrap-anywhere">
      {p.channel.name}
    </h3>
    <p className="m-0 text-sub text-muted">
      {subscribersLabel(p.channel)}
      {p.channel.handle ? (
        <>
          {" · "}
          <bdi dir="ltr">@{p.channel.handle}</bdi>
        </>
      ) : null}
    </p>
    {p.channel.about ? (
      <p dir="auto" className="m-0 max-w-full text-center text-body wrap-anywhere">
        {p.channel.about}
      </p>
    ) : null}
    <div className="flex w-full flex-col gap-2 pt-2">
      {onJoin ? (
        <Button variant="main" wide onClick={onJoin}>
          {t("channel.join")}
        </Button>
      ) : null}
      {onLook ? (
        <Button wide variant={onJoin ? "plain" : "main"} onClick={onLook}>
          {t(onJoin ? "ch.lookFirst" : "channel.open")}
        </Button>
      ) : null}
    </div>
  </div>
)
