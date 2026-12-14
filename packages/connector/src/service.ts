/** Text of the background-service definitions `install-service` writes or prints. */
export interface ServiceSpec {
  /** Absolute path of the Bun binary that runs the connector. */
  readonly bun: string
  /** Absolute path of the connector entry script (`bin.ts`). */
  readonly script: string
  /** Keeps the T3 CLI and Bun findable: a service does not get the login shell's PATH. */
  readonly path: string
}

export const SERVICE_NAME = "nawah-connector"
export const LAUNCHD_LABEL = "app.nawah.connector"

export const systemdUnit = ({ bun, script, path }: ServiceSpec) => `[Unit]
Description=Nawah connector (links this computer's T3 Code to Nawah)
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=${bun} ${script} start
Environment=PATH=${path}
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
`

export const launchdPlist = ({ bun, script, path }: ServiceSpec) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LAUNCHD_LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${bun}</string><string>${script}</string><string>start</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>${path}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict>
</plist>
`
