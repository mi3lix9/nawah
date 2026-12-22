import type { TemplateFile } from "./files.ts"

/** The files of a small valid template, for tests. */
export const exampleFiles = (
  manifest: Record<string, unknown> = {},
  files: Record<string, string> = {},
): ReadonlyArray<TemplateFile> => [
  {
    path: "nawah-bot.json",
    text: JSON.stringify({
      schema: 1,
      name: "Bug triager",
      description: "Sorts new issues",
      category: "engineering",
      license: "MIT",
      soul: "SOUL.md",
      instructions: "INSTRUCTIONS.md",
      skills: ["skills/triage"],
      ...manifest,
    }),
  },
  ...Object.entries({
    "SOUL.md": "You sort. You don't guess.\n",
    "INSTRUCTIONS.md": "# Triage\n\nLabel each new issue.\n",
    "skills/triage/SKILL.md": "---\nname: triage\ndescription: Sort new issues\n---\n\n# Triage\n",
    "skills/triage/references/labels.md": "bug, feature\n",
    "README.md": "Not part of the template\n",
    ...files,
  }).map(([path, text]) => ({ path, text })),
]
