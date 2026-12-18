import { mkdir, mkdtemp, symlink, truncate, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { bridgeLine, type BridgeOptions } from "../src/mcpBridge.ts"

const link = { nawahUrl: "http://nawah.test/", connectorToken: "tok" }

const media = {
  id: "md_00000000-0000-4000-8000-000000000001",
  kind: "image",
  contentType: "image/png",
  name: "é.png",
  size: 3,
  width: null,
  height: null,
  durationMs: null,
  waveform: null,
}

/** A fake Nawah: `/api/media` answers `upload`, `/api/mcp` lists one Bot tool. */
const fakeNawah = (upload: () => Response) => {
  const seen: Array<{ url: string; headers: Record<string, string>; body: Uint8Array | null }> = []
  const fetch = (async (url: string, init: RequestInit) => {
    const isMedia = url.endsWith("/api/media")
    seen.push({
      url,
      headers: init.headers as Record<string, string>,
      body: isMedia ? new Uint8Array(await (init.body as Blob).arrayBuffer()) : null,
    })
    if (isMedia) return upload()
    const { id, method } = JSON.parse(String(init.body)) as { id: number; method: string }
    return Response.json({
      jsonrpc: "2.0",
      id,
      result: method === "tools/list" ? { tools: [{ name: "messages_send" }] } : {},
    })
  }) as unknown as typeof globalThis.fetch
  return { seen, fetch }
}

const call = (path: unknown) =>
  JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "media_upload", arguments: { path } } })

const run = async (options: BridgeOptions, line: string) => JSON.parse((await bridgeLine(line, options))!)

const tmp = () => mkdtemp(join(tmpdir(), "nawah-media-"))

describe("the media_upload tool", () => {
  it.live("is listed next to Nawah's tools, but not when Nawah lists none", () =>
    Effect.promise(async () => {
      const nawah = fakeNawah(() => new Response())
      const out = await run(
        { link, t3ThreadId: "t", fetch: nawah.fetch },
        '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
      )
      expect(out.result.tools.map((t: { name: string }) => t.name)).toEqual(["messages_send", "media_upload"])
      expect(out.result.tools[1].inputSchema.required).toEqual(["path"])
      const none = { fetch: (async () => Response.json({ jsonrpc: "2.0", id: 1, result: { tools: [] } })) as never }
      const empty = await run({ link, t3ThreadId: null, ...none }, '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
      expect(empty.result.tools).toEqual([])
    }),
  )

  it.live("uploads the file with the bridge's credentials and answers the Media JSON", () =>
    Effect.promise(async () => {
      const dir = await tmp()
      const path = join(dir, "é.png")
      await writeFile(path, new Uint8Array([1, 2, 3]))
      const nawah = fakeNawah(() => Response.json(media, { status: 201 }))
      const out = await run({ link, t3ThreadId: "thr-1", fetch: nawah.fetch, root: dir }, call(path))
      expect(JSON.parse(out.result.content[0].text)).toEqual(media)
      expect(out.result.isError).toBeUndefined()
      expect(nawah.seen).toHaveLength(1)
      expect(nawah.seen[0]).toMatchObject({
        url: "http://nawah.test/api/media",
        headers: {
          authorization: "Bearer tok",
          "x-nawah-t3-thread": "thr-1",
          "content-type": "image/png",
          "x-nawah-media": '{"name":"\\u00e9.png"}',
        },
      })
      expect([...nawah.seen[0]!.body!]).toEqual([1, 2, 3])
    }),
  )

  it.live("refuses a missing path, a directory, a missing file and a file over 100 MB, without calling Nawah", () =>
    Effect.promise(async () => {
      const dir = await tmp()
      await mkdir(join(dir, "folder"))
      const big = join(dir, "big.bin")
      await writeFile(big, "")
      await truncate(big, 100 * 1024 * 1024 + 1)
      const nawah = fakeNawah(() => Response.json(media, { status: 201 }))
      const options = { link, t3ThreadId: "t", fetch: nawah.fetch, root: dir }
      for (const [path, why] of [
        [undefined, /path is required/],
        [join(dir, "folder"), /not a regular file/],
        [join(dir, "nope.png"), /Could not upload/],
        [big, /over 100 MB/],
      ] as const) {
        const out = await run(options, call(path))
        expect(out.result.isError).toBe(true)
        expect(out.result.content[0].text).toMatch(why)
      }
      expect(nawah.seen).toHaveLength(0)
    }),
  )

  it.live("passes on Nawah's refusal: its message for 400, the re-link hint for 401, a network failure", () =>
    Effect.promise(async () => {
      const dir = await tmp()
      const path = join(dir, "a.txt")
      await writeFile(path, "hi")
      const text = async (upload: () => Response) =>
        (await run({ link, t3ThreadId: "t", fetch: fakeNawah(upload).fetch, root: dir }, call(path))).result.content[0]
          .text
      expect(await text(() => Response.json({ message: "Not an image" }, { status: 400 }))).toBe("Not an image")
      expect(await text(() => new Response(null, { status: 429 }))).toBe("Nawah answered HTTP 429.")
      expect(await text(() => new Response(null, { status: 401 }))).toMatch(/connect` again/)
      const down = (async () => {
        throw new Error("boom")
      }) as never
      const out = await run({ link, t3ThreadId: "t", fetch: down, root: dir }, call(path))
      expect(out.result.isError).toBe(true)
      expect(out.result.content[0].text).toMatch(/boom/)
    }),
  )

  it.live("reads only inside the thread's working folder: outside, `..` and a symlink out are refused", () =>
    Effect.promise(async () => {
      const dir = await tmp()
      const elsewhere = await tmp()
      const secret = join(elsewhere, "secret.txt")
      await writeFile(secret, "s3cret")
      await mkdir(join(dir, "sub"))
      await writeFile(join(dir, "sub", "ok.txt"), "fine")
      await symlink(secret, join(dir, "link.txt"))
      await symlink(elsewhere, join(dir, "linkdir"))
      const nawah = fakeNawah(() => Response.json(media, { status: 201 }))
      const options = { link, t3ThreadId: "t", fetch: nawah.fetch, root: dir }
      const ok = await run(options, call(join(dir, "sub", "ok.txt")))
      expect(ok.result.isError).toBeUndefined()
      expect(nawah.seen).toHaveLength(1)
      for (const path of [
        secret,
        join(dir, "sub", "..", "..", basename(elsewhere), "secret.txt"),
        join(dir, "link.txt"),
        join(dir, "linkdir", "secret.txt"),
      ]) {
        const out = await run(options, call(path))
        expect(out.result.isError).toBe(true)
        expect(out.result.content[0].text).toMatch(/outside .*working folder/)
      }
      expect(nawah.seen).toHaveLength(1)
    }),
  )

  it.live("an unlinked computer gets no upload", () =>
    Effect.promise(async () => {
      const out = await run({ link: null, t3ThreadId: "t" }, call("/etc/hostname"))
      expect(out.error.message).toMatch(/not linked/)
    }),
  )
})
