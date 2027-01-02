# Agent Calendar

One calendar for you, your agents and your bots, inside [Orca](https://github.com/stablyai/orca). They add their plans, highlight the days that matter, and ask before they move yours.

Agent Calendar started as a side project built while developing our indie casual game studio at [oneyear.fun](https://oneyear.fun) (One Year Game Studio).

![A month with releases and bot work as large blocks](images/month.png)

## What you can do

- **See everyone's work together.** Day, week, month, year, and a plan view that works like a Gantt chart. There is a sidebar panel too.
- **Plan releases.** Give a release a submit day and the number of working days its review takes. The calendar works out the answer date and warns you when the plan is late. Move the release and its open steps move with it.
- **Highlight days.** Mark a launch, or a period such as "No releases", so nobody misses it.
- **Filter** by person, bot, agent or project, and hide completed tasks when you only want to see open work.
- **Stay in charge.** When an agent wants to move your task or a release, nothing moves. You get a request with the old and new dates, you accept, decline or reply in your own words, and the agent gets a message with your answer.
- **View another Orca machine's calendar.** When your Mac is paired with another Orca desktop or `orca serve` host, open that machine's `Calendar` workspace in read-only mode without mixing it with your local plans.

![A bot asks to submit a release a day earlier](images/request.png)

![The plan view](images/plan.png)

## Install

Agent Calendar is for macOS. It needs Orca 1.4.276 or newer, and [Node.js](https://nodejs.org) 20 or newer on your `PATH` for the agents' tools.

```sh
orca plugin install coldfire-x/orca-agent-calendar
```

Orca shows what the plugin may do and asks you to approve it. Then press **Calendar** in the status bar, or run **Open calendar** from the command palette; it opens both the full calendar page and the **Calendar** tab in Orca's right sidebar. The first time, Orca adds a small folder workspace named Calendar, because a full-size page needs a file to open.

## Let your agents use it

The tools carry their own instructions, so you never explain how the calendar works. Give an agent the tools, then say what you want.

**1. Give them the tools, once**

- **Bots:** in the bot's tools settings, switch on **Your MCP servers**. Do this for each bot that should use the calendar.
- **Agents** such as Claude Code or Codex: every agent Orca starts after the install has the tools. Restart one that was already running. You can switch the tools off for an agent or a workspace in **Settings → MCP servers**.

**2. Ask in plain words**

> Add your plan for next week to the calendar.

> Read the calendar before you suggest a release date.

> Put the 2.1 release in the calendar: submit on 28 December, three working days of review.

> Highlight 1 to 3 January as no releases.

**3. Make it a habit (optional)**

Add a line like this to a bot's standing instructions:

> Keep the shared calendar current. Read it before you plan or promise a date, add your own work with dates, and never move my tasks or a release without asking through the calendar.

To check that a bot has the tools, ask it "What's on the calendar this week?". If it has no calendar tool, the switch in step 1 is off or the bot needs a restart.

| Tool | What it does |
| --- | --- |
| `calendar_read` | Reads plans, releases, blocked periods, and answers to the agent's requests |
| `calendar_add` | Adds plans, milestones and highlighted days; without a date, the item goes to your inbox |
| `calendar_add_release` | Adds a release with its steps, review days and due date |
| `calendar_update` | Changes the agent's own work, or asks you to move something else |
| `calendar_delete` | Deletes the agent's own work |

An agent may change the work it does itself, and items it added that are not yours. For your tasks, other agents' work and every release it can only ask for new dates.

This rule prevents accidents; it is not a security wall. Agents say who they are, and an agent that can edit files on your computer could edit the calendar file too.

### What happens when you answer

Press **Reply…** to write to the agent. Your words go along with **Accept** or **Decline**. With **Only reply** you do neither: the dates stay, the request closes, and the agent acts on what you wrote and asks again if it still needs other dates.

A few seconds after you answer, the agent that asked gets a message in the chat or terminal it asked from, and goes on with its work. The pause leaves you time to undo; if you undo later, it is told that too. Several answers in a row arrive as one message.

- A **bot** whose chat cannot take the message gets it in its Home Chat.
- An **agent that has quit** cannot be told. You get a notification, and it sees the answer when it next reads the calendar.
- **Codex** does not tell its tools which terminal it runs in, so a Codex agent sees the answer when it next reads the calendar. The same goes for agents outside Orca.
- Only your answers send a message. Other changes you make are there when an agent reads the calendar.

Each message starts a turn for that agent, like one you type yourself.

## View another Orca machine's calendar

Each machine keeps its own calendar. If you pair a second Mac (or a Linux server running `orca serve`) with your Orca app, you can view that machine's calendar **read-only** from your Mac:

1. **Install Agent Calendar on both machines** — on this Mac, and on the paired machine:
   ```sh
   orca plugin install coldfire-x/orca-agent-calendar
   orca plugin install coldfire-x/orca-agent-calendar --environment <server>
   ```
   Approve the plugin on each machine when Orca asks. (On a headless `orca serve` machine, the plugin registers its `~/.agent-calendar/Calendar` folder workspace automatically; if it has not appeared yet, run `orca repo add --path ~/.agent-calendar/Calendar --kind folder --environment <server>` once.)
2. **Open the remote `Calendar` workspace in Orca's left sidebar** (`Cmd + B`), under that paired machine's section.
3. **Open `Calendar.agentcal`** from the **Files** tab in Orca's right sidebar.

The remote calendar opens with a **`Viewing <machine> — Read-only.`** banner, supports every view (Day, Week, Month, Year and Plan), search, filters, and item/request details, and updates live as remote agents change their plans. Your local Mac's own calendar, right-sidebar panel, status bar, notifications and Apple Calendar copy stay completely separate; press **Open local calendar** in the banner (or **Calendar** in the status bar) to jump back to this Mac's calendar.

## Copy to Apple Calendar

Turn on **Show in Apple Calendar** at the bottom of the sidebar panel, or in the calendar list of the full calendar. macOS asks once whether Orca may use your calendars. If your Mac uses iCloud calendars the copy goes there, so your iPhone and iPad see it too; otherwise it stays on this Mac.

The plan goes to its own calendar, named Agent Calendar, and is kept up to date while Orca runs. It is one-way: a change you make there is replaced, and your other calendars are never read or changed. Turning it off removes the copy. Public holidays and items without a date are not copied.

## Your data

Everything is in one file on your computer: `~/.agent-calendar/calendar.json`. The plugin collects nothing and sends nothing over the network itself; if you turn that copy on and use iCloud calendars, macOS syncs it through your iCloud account. An agent that reads the calendar passes what it reads to its own AI provider, like any other text it works with. Uninstalling the plugin leaves the file, so delete the folder yourself if you no longer want it.

## What the plugin may do

Orca asks you to approve these:

| Access | Why |
| --- | --- |
| Runs its own code | Keeps the calendar file, tells the page when an agent changed it, and sends an agent your answer with the `orca` command |
| Read workspaces | Finds the Calendar workspace |
| Change workspaces | Opens the calendar page in it |
| Show notifications | Tells you when an agent asks for something, or could not be told your answer; you can turn this off in the calendar |
| Your calendars (macOS asks, only if you turn the copy on) | Writes the Agent Calendar copy |
| MCP server `calendar` | Gives agents the five tools above |

## Known limits

- Weeks start on Sunday.
- Holidays: none, or China for 2027. Regions are in [`src/holidays.mjs`](src/holidays.mjs), and more are welcome.
- Apple Calendar gets a copy, but changes made there do not come back. There is no Google Calendar sync.
- The pages need the Orca desktop app; Orca in a web browser cannot show them.
- Agents on a machine that is not paired as an Orca workspace do not reach this Mac's calendar; paired remote Orca servers have their own calendar, viewed read-only from your Mac.

## Develop

There is no build step and there are no dependencies.

```sh
node --test test/*.test.mjs   # rules, file and MCP server
node tools/page.mjs           # the pages in headless Chrome, with the real worker
node tools/page.mjs images    # draw the listing images again
orca plugin validate .
orca plugin dev watch .       # load this folder into Orca
```

GitHub runs the tests and the page checks on every push. `test/fixtures` holds calendars saved by released versions: add one when a release changes what is saved, and never edit an old one.

- `src/core.mjs`: the rules, shared by the pages, the worker and the agents' tools
- `src/store.mjs`: the calendar file and its lock
- `src/worker.mjs`: runs in Orca
- `src/tell.mjs`: the message an agent gets when you answer
- `src/mcp.mjs`: the agents' tools
- `ui/`: the two pages

## Licence

[MIT](LICENSE)
