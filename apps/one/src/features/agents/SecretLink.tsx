// An address that lets whoever has it in: hidden until asked for, with Copy, and a new one that ends the old one, asked
// once first.
import { One } from "one"
import { useState } from "react"
import { t } from "../../i18n.ts"
import { Button, Confirm, Icon, useToast } from "../../ui/index.ts"
import { Code } from "../bot/turn/Code.tsx"

export const SecretLink = ({
  text,
  label,
  hint,
  renew,
}: {
  text: string
  label: string
  hint: string
  /** Makes a new one; without it there is nothing to renew. */
  renew?: () => unknown
}) => {
  const toast = useToast()
  const [shown, setShown] = useState(false)
  const [asking, setAsking] = useState(false)
  const copy = () =>
    void One.Clipboard.setString(text).then(
      (ok) => toast(t(ok === false ? "copyFailed" : "common.copied")),
      () => toast(t("copyFailed")),
    )
  return (
    <div className="flex flex-col gap-2 rounded-card bg-surface-2 p-4">
      <p className="m-0 text-sub font-semibold">{label}</p>
      {shown ? <Code text={text} label={label} /> : null}
      <div className="flex flex-wrap gap-2">
        {shown ? (
          <>
            <Button variant="main" onClick={copy}>
              <Icon name="copy" size={18} />
              {t("me.copy")}
            </Button>
            {renew ? <Button onClick={() => setAsking(true)}>{t("bs.newLink")}</Button> : null}
          </>
        ) : (
          <Button onClick={() => setShown(true)}>
            <Icon name="eye" size={18} />
            {t("bs.showLink")}
          </Button>
        )}
      </div>
      <p className="m-0 text-meta text-muted">{hint}</p>
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("bs.newLinkAsk")}
        text={t("bs.newLinkSure")}
        action={t("bs.newLink")}
        onConfirm={() => void renew?.()}
      />
    </div>
  )
}
