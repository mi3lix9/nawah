# Policies, agreement and server check

Both stores want public policies, agreement before someone posts, and a way to reach whoever is responsible. Every Nawah server has its own owner, so each server speaks for itself: its text comes from the server, filled in from the owner's settings.

## 1. Who has policies

A server has policies when its owner set `NAWAH_OPERATOR` and `NAWAH_CONTACT_EMAIL`. One without the other stops the start, and so does a policy link without both. A server without them behaves as before: nobody is asked to agree, and its pages say that it hasn't said who runs it.

| Variable | Fills in |
|---|---|
| `NAWAH_OPERATOR` | the name of the person or company who runs the server |
| `NAWAH_CONTACT_EMAIL` | the contact email |
| `NAWAH_OPERATOR_COUNTRY` | two letters (`SA`): the country, and the law of the Terms |
| `NAWAH_CHILD_SAFETY_EMAIL` | the child safety email; default: the contact |
| `NAWAH_CHILD_SAFETY_AUTHORITY` | who child abuse is reported to |
| `NAWAH_HOST`, `NAWAH_HOST_COUNTRY` | the hosting company, and the country (two letters) the server is in |
| `NAWAH_FILE_HOST` | the company that stores photos and files, when it is another one |
| `NAWAH_EMAIL_SERVICE` | the company that sends email; default `Resend`, only while the server sends email |
| `NAWAH_BACKUP_DAYS`, `NAWAH_LOG_DAYS` | how long backups and the hosting company's logs are kept |
| `NAWAH_LIABILITY` | the amount the Terms limit liability to |
| `NAWAH_POLICIES_DATE` | `YYYY-MM-DD`, the effective date |
| `NAWAH_POLICIES_VERSION` | a whole number, default 1; raising it asks everybody to agree again |
| `NAWAH_POLICIES_NOTICE_DATE`, `NAWAH_POLICIES_NOTICE`, `NAWAH_POLICIES_NOTICE_AR` | a coming change (§6): the day it starts, and one sentence on it, the Arabic one optional |
| `NAWAH_PRIVACY_URL`, `NAWAH_TERMS_URL` | the owner's own pages, instead of Nawah's text |
| `NAWAH_APP_PUBLISHER` | `off`, `on`: this operator also publishes the app in the stores |

A missing optional value leaves its sentence out. Nothing is ever shown in brackets. Countries are codes so both languages can name them.

**`NAWAH_APP_PUBLISHER`.** The drafts speak as the app's publisher. On somebody else's server that would be untrue ("Nawah is published by …", the app-store clause, what our relay receives), so those parts show only when it is on.

## 2. The pages

`/privacy`, `/terms`, `/rules`, `/child-safety`, `/support`, without an account, in English and Arabic.

- The text is in `packages/contracts/src/policies/` (a subpath, not in the main export, so it stays out of the app's bundle). The server and the fake backend make a page of it.
- `GET /api/policies/<page>?lang=en|ar` answers a `PolicyDoc` (title, date, blocks of plain text, lists and tables), or 404 without policies. The text comes from the server and not from the app, so an older app always shows the version its server asks people to agree to.
- The app draws it: alone when signed out, as a page of the app when signed in, in a sheet over sign-up. `?lang=ar` opens the Arabic one, and a button changes the language of the page.
- The web app's server also writes the text into the page for readers without JavaScript (store crawlers).
- With a link of the owner's own, the page says where the policy is, and every link goes there.

## 3. Agreeing

- **Version**: `<text>.<owner>`, such as `1.1`: `POLICY_TEXT_VERSION` in the code, raised by whoever makes an important change to the text, and `NAWAH_POLICIES_VERSION`. `GET /api/info` sends it as `policiesVersion`, null without policies.
- **Sign-up**: the last step has one line with links and a box, "I am 16 or older", not ticked. `SignUpRequest.agreed` is `{ version, oldEnough: true }`. With policies the server refuses sign-up without it, or with another version.
- **Kept** in `policy_agreements` (person, version, time), in the account's transaction. The row also stands for the age box. It goes with the account.
- **People with an account**: `server.mine` says `agreed: false`, and the app shows one page before anything else: the same line and box, Agree, or Sign out. `server.agree` stores it.
- The server refuses `messages.send`, `messages.edit`, `messages.forward`, `stories.post` and `stories.reply` from a person who hasn't agreed: `Forbidden`, code `agree-first`. Bots post as themselves and aren't asked.

**Older apps** can't show the box. Reading still works. Posting and signing up fail with a sentence that says to update Nawah. An Arabic app from before this shows the posting sentence in English, and for sign-up its general one, because it only knows the sentences it was built with. Letting older apps post without agreeing was the other choice; it would make the rule untrue for exactly the people it is for. A server that sets no operator asks nothing of anyone, so nothing changes until its owner decides.

## 4. `GET /api/info`

New, all with decoding defaults: `operator`, `contact`, `privacyUrl`, `termsUrl`, `policiesVersion`, `policyNotice` (null) and `safety` (false).

`safety` is true when the server has an operator and a contact, and everything in `apps/server/src/policies/safety.ts` is on: `reports`, `blocking`, `accountDeletion`. All three are, so what is left is an owner: without one nobody answers a report, and `safety` is false.

## 5. Adding a server on a phone

After the address is checked, the sheet says who runs the server, how to reach them and where their policies are, before the person joins. The web isn't limited: its server is its own origin.

| Build setting | Default | What |
|---|---|---|
| `ONE_PUBLIC_NAWAH_REQUIRE_SAFETY` | unset | `1`: a server without `safety` is refused. Turn on once reports and deletion are merged |
| `ONE_PUBLIC_NAWAH_BLOCKED_SERVERS` | unset | the https address of the list of blocked servers |

The list is `{ "hosts": ["bad.example"] }`. A name blocks itself and everything under it, whatever the port. The app gets it when it starts and before it adds a server, keeps the last one on the phone, and uses that when it can't get a new one. A phone already on a blocked server sees a page that says so and lets them choose another.

## 6. Telling people before a change

The texts promise a notice in the app at least 14 days before an important change. The owner announces it with a date and a sentence.

- `GET /api/info` sends it as `policyNotice` (`from`, `en`, `ar`) until its day begins, at midnight UTC.
- **In the app**: a quiet card over the chats (over the Rooms in a workspace) for everyone signed in, until they close it or open the policies from it. That is kept on the device, per person and notice, so another device shows it once too. The closed list's strip shows a button for it.
- **On the pages**: it stands first on every policy page but Support, until the day. The server puts it into the `PolicyDoc`, so older apps and readers without JavaScript see it too.
- **When the day comes** the notice goes. Nothing is accepted by itself: the owner raises `NAWAH_POLICIES_VERSION` that day, and §3 asks everybody.
- **The 14 days** are counted from the server's first start with the notice, since nobody can have seen it before. The server keeps the date and the English sentence of the notice it shows (`server_state.policy_notice`). At a start with any other notice, the date must be 14 days ahead or more, or the server doesn't start and names the earliest one. A notice it has kept passed that already, so later restarts are free. Asking the owner for the day they first showed it was the other choice; nothing would check it.
