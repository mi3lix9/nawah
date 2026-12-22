import { BOT_TEMPLATES, type BotTemplatePackage } from "@nawah/contracts"
import { digestPackage } from "./digest.ts"

// Nawah's own templates, for the server and the client: they work without the public gallery. packages/registry
// publishes the same ones from its seed folder, which `seed/convert.ts` writes from here.

const LICENSE = `MIT License

Copyright (c) 2026 Nawah contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`

const ABOUT = {
  assistant: { category: "assistant", description: "Answers questions and helps with everyday tasks" },
  coder: { category: "engineering", description: "Makes small, tested changes in your project" },
  reviewer: { category: "engineering", description: "Reviews a change and says what blocks it" },
  writer: { category: "writing", description: "Drafts, edits and summarizes text in your voice" },
}

export interface NawahTemplate {
  readonly id: string
  readonly package: BotTemplatePackage
  readonly digest: string
}

export const NAWAH_TEMPLATES: ReadonlyArray<NawahTemplate> = BOT_TEMPLATES.flatMap((template) => {
  if (template.id === "blank") return []
  const pkg: BotTemplatePackage = {
    schema: 1,
    name: template.name,
    ...ABOUT[template.id],
    license: "MIT",
    licenseText: LICENSE,
    author: { name: "Nawah", url: "https://github.com/mi3lix9/nawah" },
    photo: null,
    soul: `${template.soul}\n`,
    instructions: `${template.instructions}\n`,
    chatMode: template.chatMode,
    skills: [],
    automations: [],
    connect: [],
    firstTask: null,
  }
  return [{ id: template.id, package: pkg, digest: digestPackage(pkg) }]
})
