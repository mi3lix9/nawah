import { Context, type Redacted } from "effect"

/** What the server's operator decides about templates (`ServerConfig`). */
export interface TemplateConfig {
  /** The folder with the public gallery's index.json; null: off. */
  readonly registryUrl: string | null
  readonly githubToken: Redacted.Redacted | null
  /** Who, besides the server's owner and a workspace's admins, may take templates out of this server's gallery. */
  readonly adminIds: ReadonlySet<string>
}

/** Left out, nothing outside this server is read by itself. */
export const TemplateSettings = Context.Reference<TemplateConfig>("@nawah/server/templates/TemplateSettings", {
  defaultValue: () => ({ registryUrl: null, githubToken: null, adminIds: new Set() }),
})
