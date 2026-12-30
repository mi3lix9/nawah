import type { Filled, PolicyText } from "./index.ts"
import { when } from "./index.ts"

const days = (n: number) => (n === 1 ? "1 day" : `${n} days`)

/** "Who we are" at the top of the Privacy Policy and the Terms. */
const who = (f: Filled) =>
  `${f.publisher ? "Nawah is made and published by" : "This server is run by"} ${f.operator}${when(f.country, `, ${f.country}`)} ("we"). Contact: ${f.contactLink}.`

const privacy = (f: Filled) => `
## In short

- We don't sell your data, show ads or track you.
- Nawah isn't end-to-end encrypted. Whoever runs a server can read what is stored on it.
- A Bot passes messages to its owner's computer and to an AI company. We ask you first.
- You can delete your account, and what you wrote, in the app or on the [Delete my account](/delete-account) page.

## # Who we are, and what this covers

${who(f)}

${
  f.publisher
    ? `This policy covers the Nawah app and the server we run at ${f.siteName} ("our server").

**Other servers.** The app can connect to servers run by other people or companies. Whoever runs a server decides what it keeps, for how long, and who can see it. Ask them for their policy; the app shows their contact and policy before you join. We can't see, change or delete what is on their server. "Who else receives data" lists the little that still reaches us.

**Company servers.** If your company runs the server, it is responsible for your data there and may set its own rules.`
    : `This policy covers the server we run at ${f.siteName} ("our server"). The Nawah app is published by someone else, who has a policy of their own for it. Other servers have other owners: this policy doesn't cover them.`
}

## # What we collect on our server

| What | Why | Needed |
| Name, email, password (stored only as a one-way hash) | Your account and signing in | Yes |
| Handle, profile photo, status | So people can find and recognise you | Optional |
| Messages, comments, posts, polls, reactions, stickers | To deliver and show them | When you send them |
| Photos, videos, voice messages, files | The same. We remove the hidden location from photos and videos when they arrive. Anything sent as a File stays exactly as it is, with any location inside it | When you send them |
| A location you send in a chat | To show it there | Only when you send it |
| A contact card you send (someone's name, phone or email) | To show it. Send only what they would agree to | Only when you send it |
| Contacts you add in Nawah, private names, blocks, folders, settings | To make them work. We don't read your phone's address book | Optional |
${when(f.stories, "| Stories, who viewed them and their reactions | To show them, and to show you your viewers | When you use Stories |")}
| Last time online, how far you have read | Last seen, unread counts and read receipts. How far you read is stored for unread counts even when read receipts are off | Yes; you choose who sees it |
| Signed-in devices: a name such as "Chrome on Linux" | To show and end your sessions | Yes |
| A notification address from Google, Apple or your browser | To send notifications | Only if you turn them on |
| IP address | To limit abuse. Kept in memory for up to about an hour, not in our database.${when(f.logDays, ` Our hosting company may log it for up to ${days(f.logDays ?? 0)}.`)} | Yes |
| When you agreed to our Terms, and to which version | To show that you did | Yes |
| Reports you send or that are about you, with a copy of what was reported and up to 5 messages before it | Safety. Only the people who run this server read them; a Group's moderators see what was reported in their Group, not who reported it | When a report is made |

An "anonymous" poll hides who voted from other people. Our server still stores the vote so nobody votes twice.

Nawah has no advertising, no analytics and no tracking.

## # Why we may use it

- **To give you the service you asked for:** account, messages, notifications.
- **For safety, which is a legitimate interest:** limits, reports, bans.
- **With your permission:** Bots and their AI company, camera, microphone, photos, location, notifications. You can take it back at any time.
- **Because the law requires it.**

## # Bots and AI

A Bot is an AI helper run by a person, on that person's own computer.

- Before you first write to a Bot, the app shows who runs it and which AI company receives the text, and asks you.
- It receives what you send it. In a Room it can also receive up to 20 earlier messages, with names. If you say no, your messages are left out.
- You can take your answer back in Settings → Privacy and safety → Privacy → Bots and AI companies.
- Without asking, a Bot in a Group still sees the members' names, and that someone joined or left. It doesn't see what you write.
- If you write to a Bot by email, Telegram or another service outside Nawah, we can't show you this question. Whoever runs that address must tell you.
- A Bot may have its own privacy policy and website; if so, its profile links to them. If it has none, the Bot rules in our [Terms](/terms) apply.
- The Bot's owner decides what happens to the text on their computer. The AI company follows its own policy. We can't delete it there.
- If a Bot's owner turns on summaries, the Bot reads the messages it summarises. The Room shows this.
- Bots make mistakes. Check important answers. You can report any reply.
- We don't use your messages to train AI.

## # Who else receives data

| Who | What | When |
| People in your chats${f.channels ? ", Groups and Channels" : " and Groups"} | What you post there.${when(f.channels, " Public Channels can be read by anyone with an account; their name, photo and description by anyone.")} | Always |
${when(f.host, `| ${f.host}${when(f.hostCountry, `, ${f.hostCountry}`)} | Everything on our server, stored for us | Always |`)}
${when(f.fileHost, `| ${f.fileHost} | Photos, videos, files, stored for us | Always |`)}
${when(f.emailService, `| ${f.emailService} | Your email address and the code or notice | When we email you |`)}
| Google, Apple or your browser's maker | Notifications, with the sender's name and some text unless you turn on "Hide names and text" | If notifications are on |
| A Bot's owner and AI company | See "Bots and AI" | With your permission |
| Authorities | Only what a valid legal order requires, or what is needed to prevent serious harm. We tell you unless the law forbids it | Rarely |

${when(f.publisher, `**If you use another server,** we receive only a notification address, the time and a count, so we can pass on "New message". It has no name or text, and we don't learn which chat it is. If you send a report to us, we receive that report.`)}

Link previews are fetched by the server, so the website doesn't see you. Opening a link does show the website your IP address.

We never sell data. If ${f.publisher ? "Nawah" : "this server"} is ever handed to someone else, we tell you first and this policy keeps applying until you are told otherwise.

${when(
  f.hostCountry,
  `## # Where it is kept

Our server is in ${f.hostCountry}. If you live elsewhere, your data is sent there because the service can't work otherwise. We use companies that commit to protecting it.`,
)}

## # How long we keep it

| What | How long |
| Account, messages, files | Until you delete them or your account |
${when(f.keepDays, `| Messages older than ${days(f.keepDays ?? 0)} | Deleted for good, with their files |`)}
| Deleted message | Its text is erased at once and its file within 7 days. "Deleted message", the time and its reactions stay in the chat |
${when(f.stories, "| Stories | Hidden after they expire; erased, with the list of viewers, 30 days later, unless you keep the Story on your profile. A deleted Story: within 7 days |")}
| Deleted Group | 30 days, then erased with its files |
| Sign-in sessions | ${days(f.sessionDays)} |
| Exact read times | 48 hours |
${when(f.emailService, "| Email codes | They work for 10 minutes; erased within a day |")}
| Reports, with the copy of what was reported, also when you delete the original | 90 days after they are closed, or longer if the law requires |
| Decisions about you: what, why and when | As long as you have an account |
${when(f.backupDays, `| Backups | Up to ${days(f.backupDays ?? 0)} |`)}

## # Deleting your account

In the app: Settings → Account → Delete my account. Without the app: the [Delete my account](/delete-account) page.

You are signed out everywhere at once. Your profile, messages, files, Stories and Bots are erased, normally within 24 hours and always within 30 days.${when(f.backupDays, ` Backups expire after ${days(f.backupDays ?? 0)}.`)}

What stays: replies written by others, copies people saved or forwarded (without your name),${when(f.channels, " your posts in a Channel that goes on (without your name),")} stickers you made where someone already sent them, an open report about you until it is closed, and, only if you are suspended or banned, a scrambled form of your email so that it still holds. Text already sent to a Bot's owner or AI company is out of our reach.

This works on each server separately.

## # Your rights

You can see, correct, copy and delete your data, object to a use, and take back a permission. Most of it is in Settings. For the rest, write to ${f.contactLink}; we answer within 30 days. You can also complain to your country's data protection authority; in Saudi Arabia this is SDAIA.

## # Security

${when(f.https, "Connections from the app are encrypted (https).")} Passwords are stored only as hashes, and your sign-in key is kept in your phone's secure storage. No system is perfectly safe. If a breach may harm you, we tell the authority within 72 hours and tell you without delay.

## # Age

Nawah is for people aged 16 and over, or older where your country's law says so. If we learn that an account belongs to someone younger, we delete it. Tell us at ${f.contactLink}.

## # Changes

We tell you in the app at least 14 days before an important change. For an older version, write to us.
`

const terms = (f: Filled) => `
By making an account you agree to these terms and the [Community Rules](/rules), and confirm that you have read the [Privacy Policy](/privacy).

## # Who we are

${who(f)}

## # What this covers

${
  f.publisher
    ? `The Nawah app, and the server we run at ${f.siteName}. Other servers belong to other people, who may add their own terms. We don't run, check or endorse them. The Community Rules apply to everything you do through our app, on any server.`
    : `The server we run at ${f.siteName}. The Nawah app and other servers belong to other people, who have their own terms.`
}

## # Age

You must be 16 or over, or older where your country's law says so. If you are under 18, a parent or guardian must agree to these terms.

## # Your account

Give a correct email, keep your password safe, and don't sell or hand over your account. Tell us if someone else gets in.

## # Your content

It stays yours. You let us store, copy and show it only as far as running Nawah needs, and only until you delete it, plus the time in the [Privacy Policy](/privacy). Share only what you have the right to share.

## # No tolerance for abuse

We don't tolerate objectionable content or abusive people. Breaking the [Community Rules](/rules) can lead to removed content, a suspension or a permanent ban.

## # If you run a Group${when(f.channels, " or Channel")}

Remove what breaks the rules, act on the reports you get, and have enough moderators.

## # If you run a Bot

You are responsible for what it says and does, for the computer it runs on, and for the AI account it uses. Say truthfully which AI company gets the text. Use messages it receives only to answer. Don't sell them, collect them or train AI with them. Delete them when someone asks. Don't let it pretend to be a person. You may add your own privacy policy and website to its profile. Without one, this section is the promise you make to the people who use it.

## # If you use a Bot

Its answers can be wrong. Don't rely on them for medical, legal, financial or safety decisions.

${when(
  f.publisher,
  `## # If you run a server

You are responsible for the people and content on it and for following the law there. To be reachable from our app, a server must publish a contact and its policy, take reports, let people block, and let people delete their account. We may block a server in the app if it ignores this or hosts what the Community Rules ban.`,
)}

## # Reports, decisions and appeals

You can report anything in the app. We look at reports about our server within 24 hours. If we remove your content or suspend you, we tell you why, unless the law forbids it or it could put someone in danger. You can appeal once within 30 days, in the app or at ${f.contactLink}. We answer within 14 days, and a person decides.

## # Copyright

If something on our server copies your work, write to ${f.contactLink} with: what the work is, where the copy is, how to reach you, and a statement that you own the right or act for its owner and that this is true. We remove it and tell the person who posted it, who may answer. People who do this repeatedly lose their account.

${when(
  f.publisher,
  `## # The app and its code

You may use the app as it is published. Its source code is open under its own licence, which these terms don't limit. The name and logo are not part of that licence.`,
)}

## # Ending it

You can delete your account at any time. We may stop or change the service; if we close our server, we tell you at least 30 days before, so you can save your data.

## # No guarantee

Nawah is free and offered as it is. We can't promise that it always works or never loses data. Don't use it for emergencies.

## # Our responsibility

As far as the law allows, we aren't liable for indirect losses, or for other people's content, Bots or servers${when(f.liability, `, and our total liability is limited to ${f.liability}`)}. Nothing here limits liability that the law doesn't let us limit, or rights you have as a consumer.

## # Law

${when(f.country, `The law of ${f.country} applies, and you keep the protection of the law where you live.`)} Write to us first; most problems can be solved that way.

## # Changes

We tell you in the app at least 14 days before an important change. If you don't agree, you can delete your account.

${when(
  f.publisher,
  `## # If you got the app from Apple or Google

These terms are between you and us, not Apple or Google. They don't have to support the app or answer claims about it. Apple and its subsidiaries may enforce these terms against you. You confirm that you aren't in a country, or on a list, that the United States has banned from such services.`,
)}
`

const rules = (f: Filled) => `
They apply everywhere in Nawah: names, photos, messages, Groups, Channels, Stories, stickers, Bots and Bot pages.

## Never allowed: harm to people

- Any sexual content involving someone under 18, real, drawn or made by AI, and any attempt to groom or exploit a child
- Threats, praise of violence, or helping someone commit it
- Terrorism or violent extremism: support, recruiting, funding, instructions
- Human trafficking and sexual exploitation
- Encouraging suicide, self-harm or eating disorders
- Harassment, bullying, stalking, blackmail
- Hate against people for their religion, race, nationality, sex, disability or similar
- Intimate images shared without consent, including fakes
- Private information about someone shared without consent

## Never allowed: content

- Pornography and sexual services
- Extreme gore and cruelty to animals
- What the law where you are, or where the server is, forbids, including rules on public order, religious values and public morals

## Never allowed: fraud and crime

- Scams, phishing, pyramid schemes, fake documents, counterfeit goods
- Selling drugs, weapons or other restricted goods; illegal gambling
- Pretending to be another person or organisation
- Posting what others own without permission

## Never allowed: misuse

- Spam, bulk messages, fake accounts, fake engagement
- Malware, break-ins, overloading servers, collecting people's data
- Getting around a block, a ban or a limit
- Reports you know are false

## Bots

- Everything above applies to what a Bot writes, makes or does; its owner answers for it
- A Bot may not hide that it is a Bot, or ask for passwords or card numbers

## Report and block

- **Report:** press and hold a message, or open a profile, Group, Channel, Story or Bot, then Report. You see what is sent. The other person isn't told who reported.
- **Block:** they can't write to you, and their messages are folded in Groups and Comments.
- **In danger now?** Call your local emergency number first.

We, the people who run this server, read the reports and look at each one within 24 hours. A public post is hidden while it waits if three people report it, and at once if a report says it involves a child.

## What we do

We look at how serious it is and whether it happened before: remove the content, suspend, or ban for good. Child abuse, terrorism, trafficking and real threats mean a permanent ban at once, and we report them to the authorities where the law requires.

We tell you what we removed and why, unless that could put someone in danger. You can appeal once within 30 days; see the [Terms](/terms).

Contact: ${f.contactLink}
`

const childSafety = (f: Filled) => `
**Nawah**, ${f.publisher ? "published" : "on this server run"} by ${f.operator}, has no tolerance for child sexual abuse and exploitation (CSAE).

## What we ban

Child sexual abuse material (CSAM) of any kind, real, drawn or made by AI; grooming; sextortion; trafficking; sexual comments about children; and links to or requests for any of these. Nawah is for people aged 16 and over.

## How to report it

In the app, choose Report → "A child is in danger or abused" on any message, person, Group, Channel, Story or Bot. Or write to ${f.childSafetyLink}; you don't need an account. Don't send us the image itself: tell us where it is. If a child is in danger now, call the police.

## What we do on our server

A message, post, Story or sticker is hidden as soon as it is reported. A person, Group, Channel or Bot goes to the top of our list. We look at it within 24 hours. If the report is right, we remove the content, ban the account for good, keep what the law requires as evidence, and report it ${f.authority === null ? "to the authorities" : `to ${f.authority} and other authorities`} as the law requires.

${when(
  f.publisher,
  `## On servers run by others

The report goes to the person who runs that server. You can also tell us. We can't delete content there, but we can block the server in our app.`,
)}

## The law

We follow the child safety laws that apply to us and work with the authorities.

## Contact for child safety

${f.operator}, ${f.childSafetyLink}. We can explain how we prevent and handle CSAM.
`

const support = (f: Filled) => `
${f.publisher ? `Nawah is published by ${f.operator}, who also runs the server at ${f.siteName}.` : `The server at ${f.siteName} is run by ${f.operator}.`}

## Write to us

${f.contactLink}

Say what you were doing, what happened, and on which phone or browser. Never send your password.

## Often asked

- **You can't sign in:** ${f.emailService === null ? "this server can't send email, so write to us from the address of your account." : `press "Forgot password?" on the sign-in page, and we email you a code.`}
- **You want to delete your account:** Settings → Account → Delete my account, or the [Delete my account](/delete-account) page.
- **Someone breaks the rules:** press and hold the message, then Report. The [Community Rules](/rules) say what happens next.
- **A child is in danger:** see [Child Safety](/child-safety).
- **You found a security problem:** write to us, and please don't make it public before it is fixed.

${when(f.publisher, "If you use another server, its owner can help you with your account and chats there: the app shows their contact in Settings → Help and about.")}
`

export const en: PolicyText = {
  titles: {
    privacy: "Privacy Policy",
    terms: "Terms of Use",
    rules: "Community Rules",
    "child-safety": "Child Safety Standards",
    support: "Support",
  },
  effective: (date) => `Effective: ${date}`,
  notice: (date, what) => `**This server's policies change on ${date}.** ${what}`,
  elsewhere: (operator, title, url) =>
    `This server is run by ${operator}, who has a page of their own for this:\n\n[${title}](${url})`,
  pages: { privacy, terms, rules, "child-safety": childSafety, support },
}
