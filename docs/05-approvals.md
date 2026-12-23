# Approvals

When T3 asks permission to run a tool, Nawah turns that into an **Approval** for the Bot's owner.

## ✋ The three answers

| Button | Sent to T3 | Also |
|---|---|---|
| **Allow once** | `accept` | Nothing else |
| **Always allow** | `acceptAlways` | Saves a rule for this Bot, so the same request is allowed next time |
| **Deny** | `decline` | Nothing else. The Bot reports the denial |

The first answer wins. A second answer to the same approval fails with `Conflict`.

## 👀 Who sees what

| Person | Sees |
|---|---|
| The Bot's owner | A card with what the Bot wants to do (tool, command or path) and the three buttons. Also an Inbox item and a "needs you" strip |
| Everyone else in the conversation | "Waiting for <owner>" on the card, and the turn's steps |

For one of Nawah's own tools, the owner's card says in words what will happen and where: "Post in #general, Nawah Team", with the text. The turn's steps, which everyone in the conversation sees, name the command too. The shared thread gets a message whose body is "Needs approval", later "Allowed", "Always allowed", "Denied" or "Expired".

## ⏳ When an approval ends

| Event | Result |
|---|---|
| The owner decides | The state becomes `allowed` or `denied`, and the turn continues or ends |
| The turn ends or you press **Stop** | A pending approval expires |

While any approval is pending, the Bot's status is **needs you**.

## 📏 Always-allow rules

A rule is the tool plus the **whole request text**, trimmed at both ends and otherwise unchanged. It matches only a request with the same tool and the same trimmed text.

| Saved rule | New request | Allowed? |
|---|---|---|
| `command` + `git status` | `git status` | ✅ auto-accepted, with a one-line "Allowed by your rule" step |
| `command` + `git status` | `git status --short` | ❌ asks again |
| `command` + `git commit -m "x"` | `git push --force` | ❌ asks again |

Rules never use a prefix, because a prefix such as `git commit` could let `git commit … && rm …` through. Inner spaces and newlines count, since they can change what a command does.

Your rules are listed under each Bot's settings, with a **Remove** button. Removing a rule makes that request ask again.

Next: [Inside T3 Code](06-inside-t3-code.md)
