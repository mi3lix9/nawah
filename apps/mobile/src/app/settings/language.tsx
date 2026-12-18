import type { LocalePref } from "@nawah/ui/i18n"
import { useEffect, useState } from "react"
import { Segmented } from "../../components/segmented.tsx"
import { Group, Inset, Page } from "../../features/settings/ui.tsx"
import { t } from "../../i18n/index.ts"
import { loadLocalePref, setLocalePref } from "../../locale.ts"

/** Language: saved on this phone; a new choice restarts the app in that language and direction. */
export default function LanguagePage() {
  const [language, setLanguage] = useState<LocalePref>("system")
  useEffect(() => void loadLocalePref().then(setLanguage), [])
  const options: ReadonlyArray<readonly [LocalePref, string]> = [
    ["system", t("me.system")],
    // Each language in its own words, so anyone can find theirs.
    ["en", "English"],
    ["ar", "العربية"],
  ]
  return (
    <Page>
      <Group>
        <Inset>
          <Segmented
            role="radiogroup"
            label={t("me.language")}
            value={language}
            options={options.map(([value, label]) => ({ value, label }))}
            onChange={(v) => (setLanguage(v), void setLocalePref(v))}
          />
        </Inset>
      </Group>
    </Page>
  )
}
