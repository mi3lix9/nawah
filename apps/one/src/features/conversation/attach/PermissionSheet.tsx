// Something this device doesn't allow yet: what it is for, and the steps to turn it on.
import { One } from "one"
import { t } from "../../../i18n.ts"
import { Button, Icon, type IconName, Sheet } from "../../../ui/index.ts"

export type Permission = "mic" | "camera" | "photos" | "location"
const ICON: Record<Permission, IconName> = { mic: "mic", camera: "camera", photos: "image", location: "mapPin" }
const web = process.env.ONE_PLATFORM === "web"

/** A round icon, a title and a sentence. */
export const Ask = ({ icon, title, text }: { icon: IconName; title: string; text: string }) => (
  <div className="flex flex-col items-center gap-1.5 px-4 pt-2 text-center">
    <span className="mb-2 flex h-18 w-18 items-center justify-center rounded-pill bg-accent-soft text-accent-text">
      <Icon name={icon} size={32} />
    </span>
    <h3 className="m-0 text-title leading-tight font-bold">{title}</h3>
    <p className="m-0 text-body text-muted">{text}</p>
  </div>
)

export const PermissionSteps = ({ what }: { what: Permission }) => {
  const name = t(`off.name.${what}`)
  // A page can't open the browser's settings; the app opens its own.
  const steps = web
    ? [t("off.web1"), t("off.web2", { name }), t("off.web3")]
    : [t("off.step1"), t("off.step2", { name }), t("off.step3")]
  return (
    <>
      <Ask icon={ICON[what]} title={t(`off.${what}`)} text={t(`off.${what}Text`)} />
      <ol className="m-0 flex list-none flex-col gap-2 px-5 py-3">
        {steps.map((step, i) => (
          <li key={step} className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-pill bg-accent-soft text-meta font-semibold text-accent-text"
            >
              {i + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
    </>
  )
}

export const PermissionButtons = ({ onClose }: { onClose: () => void }) =>
  web ? (
    <Button variant="main" wide onClick={onClose}>
      {t("off.ok")}
    </Button>
  ) : (
    <>
      <Button variant="main" wide onClick={() => (onClose(), void One.openSettings())}>
        {t("off.open")}
      </Button>
      <Button wide onClick={onClose}>
        {t("off.notNow")}
      </Button>
    </>
  )

export const PermissionSheet = ({ what, open, onClose }: { what: Permission; open: boolean; onClose: () => void }) => (
  <Sheet label={t(`off.${what}`)} open={open} onCancel={onClose} foot={<PermissionButtons onClose={onClose} />}>
    <div className="pt-4">
      <PermissionSteps what={what} />
    </div>
  </Sheet>
)
