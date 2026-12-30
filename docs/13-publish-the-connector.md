# Publish the connector

`nawah-connector` is not on npm yet. This page is for the person who publishes it: once, by hand, and later from GitHub.

What goes to npm is one JavaScript file for Node 22 or later and Bun, made by `bun run build:npm` in `packages/connector` (from `src/`, `npm/README.md` and `scripts/npm.ts`). It has no dependencies and runs nothing when it is installed. `test/npm.test.ts` packs it and connects a computer with it.

Use `npm` here and nowhere else in this repo: Bun can't publish with provenance.

## 1. The first version, by hand

npm links a GitHub repository only to a package that exists, so the first version comes from your computer.

1. Make an account on [npmjs.com](https://www.npmjs.com/signup) and turn on two-factor authentication. A security key or passkey is best.
2. Check that the name is still free: `npm view nawah-connector` must answer 404. If somebody took it, change `CONNECTOR_PACKAGE` in `packages/contracts/src/connector.ts`, and the name in `packages/connector/npm/README.md` and these docs.
3. On an up-to-date, clean `main`:

   ```sh
   bun install --frozen-lockfile
   cd packages/connector
   bun run test
   bun run build:npm
   npm login
   npm publish ./dist/npm --dry-run   # look at the list: five files
   npm publish ./dist/npm --access public
   ```

4. From another folder, run `npx -y nawah-connector@latest --version`. It must print the version.

## 2. Turn the new command on

Only after step 1 works. One change, one commit:

1. In `packages/contracts/src/connector.ts`, set `CONNECTOR_ON_NPM` to `true`. The server then gives out `npx -y nawah-connector@latest connect …`, and the app asks for Node instead of Bun and this repo, in both languages. The app follows the command it gets, so a server that isn't updated yet still shows steps that work.
2. In [Connect your computer](03-connect-your-computer.md), replace the note at the top and the alias with:

   ```sh
   alias connector='npx -y nawah-connector@latest'
   ```

3. Take out what says it isn't published: the first part of `packages/connector/npm/README.md` (the build leaves it out by itself), the first line of this page, two rows of the [Roadmap](12-roadmap.md) and the last row of the deviations in `specs/v0/SPEC.md`.
4. Deploy the server, then the app.

To go back, set it to `false` and deploy the server.

## 3. Later versions, from GitHub

Set this up when the second version is ready: npm forgets a new link that isn't used within 2 days.

1. Move the workflow to where GitHub runs it, and merge that. Your GitHub login needs the `workflow` scope to push it (`gh auth refresh -s workflow`).

   ```sh
   git mv packages/connector/npm/publish-connector.yml .github/workflows/
   ```

2. On npmjs.com, open the package → **Settings → Trusted publishing → GitHub Actions**. Fill in the repository's owner and name, and `publish-connector.yml` as the workflow. Allow only `npm stage publish`.
3. Under **Settings → Publishing access**, choose **Require two-factor authentication and disallow tokens**.

Then for each version:

1. Raise `version` in `packages/connector/package.json`, run `bun install`, and merge it.
2. On GitHub, **Actions → Publish connector → Run workflow**, and type the same version. It tests, packs, and sends the version to npm with provenance, which shows the commit it was built from.
3. On npmjs.com, open **Staged Packages**, look at it, and approve it with your second factor. Only then can people install it.

A version can't be changed or used again. If one is broken, publish the next, and warn about the old one with `npm deprecate nawah-connector@<version> "<why>"`.

## Old and new together

The server and connectors are updated at different times, so keep both ways working:

- A field added to a command or to `connector.hello` is optional, or has a default.
- A new command goes only to a connector that named its capability in `connector.hello` (`CAPABILITY_*` in `packages/contracts/src/connector.ts`). An older one is never sent what it doesn't know.
- When a Bot needs what a computer's connector lacks, the server refuses and the app says to update `nawah-connector` there. Nothing compares version numbers, and nothing tells people of a new version they don't need.

Next: [Connect your computer](03-connect-your-computer.md)
