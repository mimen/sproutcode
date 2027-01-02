<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/sprout/logo-dark.svg">
  <img alt="SproutCode" width="275" src="../assets/sprout/logo-light.svg">
</picture>

An unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code) built around the idea of working with a personal team of AI agents. <!-- features: branding -->

[Download for Apple silicon](https://github.com/mimen/sproutcode/releases) · [Installation and documentation](#installation-and-documentation)

_T3 Tools, Inc. has no affiliation with SproutCode and does not maintain, endorse or sponsor it._

I'm [Milad](https://github.com/mimen). I used to think anyone running more than a handful of AI agents with dedicated roles was LARPing.

Today I run 71 of them.

As models have gotten better and tools like T3 Code have made it possible to run dozens of agents concurrently, I've found myself delegating an increasingly large portion of my life to them. I use agents just as much to run my companies and manage my personal life as I do to design websites and build software.

One of my agents manages my music library. It reconciles tracks I discover on Spotify and SoundCloud, helps me acquire them through Beatport and Bandcamp, and automatically imports my purchases into rekordbox, organized by their metadata. When I sit down with my library, I get to spend my time listening to music and curating it.

Another manages the computers all of these agents run on. Another manages the AI subscriptions that power them.

At some point, I started actively looking for areas of my life that didn't have an agent responsible for them.

That's where things got interesting.

The more work I delegated, the more time I found myself spending coordinating agents, relaying information between them, catching up on conversations and figuring out which ones actually needed my attention.

I wanted to be able to spend an entire afternoon building something in one thread without spending the evening catching up on the other 70.

That's why I built SproutCode.

<details>
<summary>Contents</summary>

## Contents

| Section                                                                                       | What it covers                                                           |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [An Inbox for your agents](#an-inbox-for-your-agents)                                         | Answer requests across projects or in the original thread.               |
| [Bots are ordinary threads, but built to last.](#bots-are-ordinary-threads-but-built-to-last) | Give a thread a standing role and a schedule.                            |
| [The right information, in the right hands](#the-right-information-in-the-right-hands)        | Route information from everyday conversations to the bots that need it.  |
| [Bring the work into the conversation](#bring-the-work-into-the-conversation)                 | Review work in an interface built for the task.                          |
| [A day with SproutCode](#a-day-with-sproutcode)                                               | See what needs your attention today.                                     |
| [Inside a 71-bot setup](#inside-a-71-bot-setup)                                               | Explore the roles and handoffs in a working system.                      |
| [Building on T3 Code](#building-on-t3-code)                                                   | Follow upstream updates and try individual patches.                      |
| [Installation and documentation](#installation-and-documentation)                             | Find downloads, setup instructions, the feature reference and licensing. |

</details>

## An Inbox for your agents

Imagine you're working with an agent on a new feature for your ticketing platform.

Meanwhile, another agent has been reconciling ticket sales for an upcoming event. It's discovered that the venue has included twelve complimentary staff passes in its paid attendance figures. It's checked both reports, identified the discrepancy and prepared a recommendation.

There's really only one thing left for you to do.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-inbox-dark.png">
  <img alt="The Ticketing bot flags 12 staff passes counted as paid tickets and proposes a correction to the venue report." src="readme/sprout-inbox.png">
</picture>

_The screenshots use sample data for Sundial, a fictional event._

The **Inbox** brings together everything your agents need from you, with enough context to make a decision on the spot.

Answer a question, compare options, review a message before sending it, review a pull request for its agent to ship, complete a physical task or find time for a meeting.

SproutCode introduces a shared [asynchronous question tool](../apps/server/src/mcp/toolkits/thread/forkInbox.ts) across its supported agent harnesses, inspired by [Codex's question picker](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/handlers/request_user_input_spec.rs). Agents can continue working independently while awaiting a response.

Every request also lives in its original thread. If you're already working with that agent, answer it there. If you need more context, open the conversation and pick up exactly where the agent left off.

<details>
<summary>See the ticket count discrepancy in its original thread</summary>

The venue reported 854 paid tickets. The ticketing export shows 842 paid tickets and 12 staff passes. Review the discrepancy in the original thread or answer the same question in the Inbox.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-thread-dark.png">
  <img alt="The ticketing thread offers to separate staff passes in the draft or flag the discrepancy for the venue." src="readme/sprout-thread.png">
</picture>

</details>

## Bots are ordinary threads, but built to last.

Some conversations have a natural conclusion. Others become increasingly valuable over time.

An agent that has spent weeks working on your infrastructure has accumulated a useful understanding of your machines, their dependencies, the problems you've encountered and how you prefer to resolve them. There's a good chance you'll need that expertise again.

SproutCode calls these long-running agents **bots**.

Give a bot a standing responsibility, a brief and a schedule. Read its history, inspect its tool calls and steer it like any other project thread. Turn an existing conversation into a bot when its responsibilities extend beyond the original task.

Bots can delegate work to one another and exchange information without immediately starting a new run. Routine updates accumulate until the next scheduled wake-up. Urgent messages can wake a bot immediately.

In a well-configured system, you might go weeks without opening a particular bot's thread. Its work continues, and anything that requires your attention finds its way to the Inbox.

## The right information, in the right hands

My phone picks up new machines from my Mac mini. If the Mini goes offline, my M5 can finish pairing machines the Mini already listed. Removing a machine from the phone keeps it off the phone while it stays on the same list. <!-- features: environment-mirror -->

An agent responsible for an event is only as useful as its understanding of what's happening with that event.

A venue changes its production schedule over email. A teammate makes a commitment during a meeting. A vendor confirms a delivery over text. Each of those conversations changes what the agent needs to know.

**Inflow bots** are responsible for turning those streams of information into context for the rest of the organization.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-routing-dark.png">
  <img alt="A Bots map showing Email routing a venue confirmation to Production, a revised export to Ticketing and an invoice to Finance." src="readme/sprout-routing.png">
</picture>

Almost anything can be a useful source of information. Messages, emails, meeting transcripts, photos, bookmarks and content saved across social platforms.

Sometimes the most valuable piece of context is why you saved something in the first place.

Save a video of a nightclub and an agent might ask what caught your attention. Was it the lighting installation? The venue itself? The typography on the promotional campaign?

Each answer sends that reference somewhere different, where an agent can make use of it in future work.

Even doomscrolling gets a little more productive.

## Bring the work into the conversation

Once agents understand their responsibilities, they can anticipate what comes next.

When a graphic designer delivers artwork for an event and the artwork is approved, the next step is already known. The website, ticketing platforms and social channels each require their own dimensions.

The agent prepares those files automatically.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-campaign-dark.png">
  <img alt="After approval, the agent previews three sizes of the designer's artwork and asks whether to save them to the campaign folder." src="readme/sprout-campaign.png">
</picture>

This is where **generative UI** becomes particularly useful.

Using [T3 Code's inline HTML renderer](../apps/server/src/mcp/toolkits/html/tools.ts), agents can build custom interfaces around the work they're doing. Compare artwork at its intended dimensions, explore financial projections, inspect a deployment or review a proposed schedule.

Pair that interface with an asynchronous request and the entire review process can happen inside SproutCode.

The agent chooses how best to present the work. You decide what happens next.

## A day with SproutCode

With enough agents working in the background, even an Inbox can become overwhelming.

**Today** brings together your calendar, outstanding decisions, project priorities and the people waiting on you in a single daily briefing.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-today-dark.png">
  <img alt="Today links priorities to Inbox requests and shows three appointments on a timeline, with a gap from 12:30 to 3:30 PM." src="readme/sprout-today.png">
</picture>

Each recommendation links directly to the underlying requests. As you work through them, the briefing updates to reflect what's been resolved.

## Inside a 71-bot setup

Who needs to know when a venue moves load-in by two hours?

The bot that reads the email knows what changed. The bot responsible for the event knows which teams it affects. The production bot knows whether the crew can make the new call time. If everyone can, the schedule gets updated. If the crew is already booked, you get a decision in your Inbox.

That division of responsibility is what makes a large team of bots practical. Here are a few of the roles in this setup and how they work together.

<details>
<summary><strong>Event production</strong> · Coordinate production, ticketing and finance</summary>

Each event has its own project and a bot responsible for it. That bot keeps track of the timeline and makes sure changes reach everyone they affect. When Ticketing corrects the paid attendance figure, Finance gets the revised count before it settles with the venue.

</details>

<details>
<summary><strong>Scheduling</strong> · Turn a plan to meet into a booking</summary>

When a meeting ends with "let's catch up next week," the bot that processes the notes passes the commitment to Scheduling. Scheduling checks your calendar and prepares a personal Cal.com booking link to share.

If someone asks for a few specific times, you can offer openings directly. Here, the venue manager wants a 30-minute walkthrough. Adjust either window, then choose **Draft message** to review the reply. Both times stay open until a meeting is booked.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-walkthrough-dark.png">
  <img alt="Two open half hours on the calendar and a Draft message button for replying to the venue manager." src="readme/sprout-walkthrough.png">
</picture>

</details>

<details>
<summary><strong>Infrastructure and AI subscriptions</strong> · Keep the fleet running</summary>

When work slows down, the infrastructure bot checks connectivity between machines, traces memory and CPU spikes to individual processes and flags signs of failure.

A separate bot tracks usage limits and reset dates across AI subscriptions. It looks for capacity going unused on one plan while another is hitting its limit, and keeps track of which models providers are introducing or retiring.

</details>

<details>
<summary><strong>Design and engineering</strong> · Carry what you learn into the next project</summary>

Remember the nightclub video? If the typography caught your eye, the Lead Designer can keep it as a reference alongside your feedback. When a preference comes up across projects, the designer writes it into your personal `design.md` so the next project starts with that guidance.

The Principal Engineer does the same for engineering decisions. It maintains shared instructions, reviews low-risk pull requests from teammates and agents, and flags changes that need a closer look.

</details>

<details>
<summary><strong>Personal and business finances</strong> · Catch changes in recurring expenses</summary>

A bot compares recurring charges across personal and business accounts. If a subscription gets more expensive, it can bring the previous rate, the new rate and the relevant charges to the Inbox. It also checks for services you're paying for twice.

</details>

<details>
<summary><strong>Health</strong> · Prepare for appointments</summary>

Health bots keep track of appointments, routines and supplements. Before a visit, they can pull together what changed since the last appointment and help you prepare questions for your clinician.

</details>

<details>
<summary><strong>Home automation</strong> · Follow a repair through to completion</summary>

Home Assistant reports a low battery. The smart home bot identifies the sensor, tells you where to find it and checks which battery it takes. Replace it and choose **Mark done**. You can leave a note if needed. The bot can then verify that the sensor reconnects.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-sensor-dark.png">
  <img alt="A battery replacement task lists the sensor location and battery type. Notes are optional." src="readme/sprout-sensor.png">
</picture>

</details>

To build a team of your own, start with a job you keep doing by hand. Write down what the bot owns, where it gets its information and when it should involve you. Review its work regularly. If you keep forwarding the same update between two bots, teach them to make that handoff themselves.

## Building on T3 Code

T3 Code is one of the best pieces of software I've ever used. I want to contribute to the project, so I maintain SproutCode with two goals in mind. It should be easy to bring T3 Code's improvements into SproutCode, and just as easy for its maintainers to pick up an idea from here.

Most features live in files owned by the fork. Small hooks connect them to T3 Code, and [FORK.md](../FORK.md) records why each upstream file changed. A nightly job merges upstream releases in order on a separate branch and runs the [fork checks](../scripts/fork/check.sh) before updating `main`. [How updates work](UPGRADES.md) walks through a real merge.

Going the other way, [`/settle`](UPSTREAM.md#settle-from-the-composer) is a good place to start. It calls T3 Code's existing Settle action from the composer. Maintainers can cherry-pick the change in one commit without taking on the bot or Inbox code.

<details>
<summary>Finish the project thread with /settle</summary>

Once the resized files are in the campaign folder, type `/settle` to close out the thread without sending another message.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/sprout-settle-dark.png">
  <img alt="After exporting the artwork, typing /settle offers to settle the thread without sending a message." src="readme/sprout-settle.png">
</picture>

</details>

The [feature log](UPSTREAM.md) links each candidate to its source, identifies changes that depend on the rest of the fork and records which patches have been tested against which upstream revisions.

## Installation and documentation

For a new install on an Apple silicon Mac, choose the **arm64 disk image** in the [newest release](https://github.com/mimen/sproutcode/releases).

If you already have SproutCode, the desktop updater installs the latest release when you quit. Existing threads, settings and paired devices carry over from the earlier fork. If you're using the iPhone build, update it through TestFlight.

The [contributor checks](../scripts/fork/rules.ts) protect the fork’s hooks. The [desktop identity](../apps/desktop/src/app/DesktopAppIdentity.ts) keeps the fork separate from upstream. <!-- features: fork-rules identity -->

**For T3 Code maintainers** · Start with [`/settle`](UPSTREAM.md#settle-from-the-composer). It calls the existing Settle action and can be cherry-picked independently. The [feature log](UPSTREAM.md) lists isolated patches, test commands and upstream revisions.

To run SproutCode from source, clone [this fork](https://github.com/mimen/sproutcode) and follow the [development guide](../docs/operations/00_development.md#first-checkout).

### Set up your first bot

When a project thread has context worth keeping, choose **Bots → Make this thread a bot…**. This runs `/make-bot`, a separately installed skill that turns the thread's history into a reusable brief. Give it a schedule and connect the services it needs. The roles and integrations described above are examples you can configure in your own setup.

### Feature reference

<details>
<summary><strong>Bots and Inbox</strong> · Collaborators, handoffs, drafts and notifications</summary>

#### Bots

A bot's brief lives in a folder you choose. Open **Bots** in the sidebar on desktop and web, or the Bots tab on mobile, to find one by name or by group. Message a bot and it joins your threads until you settle it. <!-- features: bots bots-tab -->

The dots beside **Bots** show how many agents are running. The page lists what they're working on and which bot is behind it, including helpers its threads started.

- Group bots under a parent and open the map to see which bots hand work to each other.
- Open **Bots** in a thread's menu to choose collaborators. Collaborators share a thread. Each gets one note about new activity on its next run. <!-- features: owner-item collab -->
- An agent can leave a bot a message without waking it. A bot that hits a subscription limit can move to another subscription.

#### Today

A bot writes a short briefing around your schedule. See what needs a decision, who's waiting, which projects it affects and what is falling behind. Open a recommendation to review the original Inbox items together. Today crosses it off when you answer the last one. <!-- features: today -->

#### Tasks

Some work needs a person: a call only you can make, a signature, an errand. A bot does everything else first, then hands you that one part with what it already did, what stopped it and what you need to finish. **Tasks** lists them from every machine as conversations, computer work, errands and hands-on jobs. Filter by bot, department, length or place. Open one and it starts with what to do. Then pick how it turned out, give it back to the bot or say you won't do it, with words and files if you like. Words alone ask the bot something and leave the task open. What you pick can bring up to three more questions, which you answer one after the other before anything goes out. You can snooze a task, and undo each of these. On a phone the answer card sits on the reply box, and stays one line while you read what to say on a call. Turn a bot off for this under **Settings → Bots**. <!-- features: tasks -->

#### Messages between agents

Agents often write to each other in the middle of your conversation. Each of those messages is one quiet line that names the agent and opens in place. Choose **Just me** at the top of the thread, or in the title menu on a phone, to read only your own exchange, or **Agents** for theirs, one agent at a time if you like. Click an agent's name to read everything the two sent each other as one chat. Your replies from the Inbox show as your words under the item's title. <!-- features: agent-messages -->

#### Inbox

With SproutCode's Model Context Protocol (MCP) tools enabled, agents use [`t3_ask_user`](../apps/server/src/mcp/toolkits/thread/forkInbox.ts) to ask a question. The tool returns a request ID immediately. Answer in the Inbox or in the conversation on desktop, web or mobile. The answer arrives as a message in the original thread. Questions from your own threads sit in the Inbox beside those from bots. <!-- features: inbox -->

- On desktop and web, a **Requests** box under the thread details lists everything the thread is asking. Click one to open it. A question opens whole on a card above the composer, with its context and its options. So does everything else: a message draft, a task, times, an invite or a clash with their days, and a password, code or sign-in. Each also has a line in the conversation that opens it.
- On a phone the same card sits on the composer, without the keyboard. Its context makes room while you type. Everything a thread asks opens there, also clashes, invites, times to offer, passwords, sign-ins and tasks. A message shows the days it is about in one line, which opens to them. The list button beside **+**, or the count on the card, opens **Requests**: everything the thread is asking, and what you snoozed.
- Once you answer a question, the conversation has one line with what you said, at the moment you said it. Click the line to read the context again.
- A request on the composer has its own draft. Choose an option, add words to it or just reply, and step to the next one from there. Escape goes back to your message. `mod+alt+r` opens the first request.
- An open question opens by itself when its agent finishes, and when you come back to its thread, unless you're in the middle of something. On desktop and web, a password, code or sign-in does so as soon as the agent asks. Close or fold the card and it stays that way. That goes for everything it was stepping through. It opens again when the agent rewrites it after you wrote about it.
- The Inbox page answers the same way on desktop and web. You read the request, and its question and options sit on the reply box, with one button that sends what you picked and typed. Questions in a report and on Today work like this too.
- A request shows as it reads now, in the Inbox and in History. Type about it and it goes to the agent. It comes back rewritten, with the answer to what you asked as its first sentence. Older versions and messages don't show. The thread keeps them.
- Picking an option only selects it. Click it again to clear it, or pick another. Nothing goes out until you press Send, and then you have a few seconds to undo.
- An answer in a thread works as in the Inbox. It leaves at once, you can undo it for a few seconds, and it still goes out after you quit or lose the connection. This works on phones too. Typed words go to the agent and leave the question open, and you can undo those as well. The words and files go back into the box.
- Ask an agent to go through what your other threads want, and it puts their requests on its own card, one after the other. You can do the same with **Bring into a thread…** in a request's menu on desktop and web. The card names the thread that asked. Your answer goes there, closes the request everywhere, and leaves a line in both chats. Only the thread that asked acts on it. Passwords, codes and sign-ins stay where they were asked, and it works within one machine.
- A password, key or code an agent asks for has no time limit. The secure card stays open after the agent's turn, through other messages and restarts, until you answer or decline it or the agent takes it back. Your answer wakes the agent. <!-- features: secure-cards -->
- One card covers every password, code, sign-in, phone approval, unlock and captcha. The same card changes from step to step and shows what the agent is doing. You pick where a value is saved, or use it once. If the agent never says whether a value worked, the card says **Sent, not confirmed** instead of asking again. <!-- features: access-card -->
- Pick **Quick** in the filter for short decisions. Snooze an item (including natural-language times on desktop and web), revisit it in History or undo an answer. <!-- features: natural-snooze -->
- Updates that need nothing from you share the list with requests. Up to five recent ones sit under **Good to know**, one about an open request sits beside it, and the rest wait in **Quiet updates**. Group the list by bot, and each bot's updates sit under its own name. With no groups they come first, without a heading. Each opens with its text, picture, video, file, chart or payment. Say **Got it** or give it lower priority. Type to ask about it, and the answer comes back as the newest update of that story. Any thread can also send a review of work it merged before you saw it: what changed, how it was tested, and its screenshots. Reviews come first and stay until you say **Got it**. A question can show what it is about in the same viewer: up to 20 pictures, videos and pages in order, one large with the rest in a strip below. Two pictures stand side by side where there is room. On desktop and web each choice has a key: `Space` and `P`. On the iPhone, swipe an update right for **Got it** or left for the rest. <!-- features: inbox-updates -->
- Tell your bots what to send more or less of, with the thumb beside Snooze on every question, draft, task and update. After **Less like this** you can add a reason or a few words. Every bot reads it, and it never answers or approves anything. On desktop and web `R` opens it, and `M` and `L` rate at once. <!-- features: item-feedback -->
- The Inbox also opens by kind of work. **Drafts** has the messages to send, by app, with those to many people apart. **Reviews** has pull requests and content. **Decisions**, **Payments** (a yes moves money), **Money**, **Access**, **Scheduling** (times to offer, invites and clashes) and **Updates** sit under the Inbox, which still shows everything. Each place is the same list, reader and reply box, and after an answer the next item comes from the same place. They are folders in the sidebar on desktop and web, where a row shows how many it holds, and behind the Inbox's title on a phone. Drafts can also stand in columns, by whose turn it is or by what they are about. A card says who it goes to, what it is about and who wrote last, and never shows its text. **Tasks** is a folder beside them, by how each task is done. A request has the icon of its place in the list, on its own page and in its thread. What it is made of decides where it goes, and its agent says the rest. <!-- features: inbox -->
- Each place shows what matters for its kind before you open anything: who gets paid and how much, where a pull request's checks stand, the first picture of a flyer, the day and time of a meeting, whose sign-in it is. New or changed payment details take the place of what a payment is for. In the whole Inbox and in folders a row keeps one icon and one fact. What an agent didn't say is left out, never guessed. Where money goes only shows once you open the request.
- When an agent can pay something itself, the request is a payment card, and its answer names the amount, such as **Pay $462.50 now**. SproutCode writes that answer from the payment it saved. If the agent changes the payment while you look at it, the old answer is refused. With changed details, paying is the last answer and not the first.
- **Filter** narrows the Inbox to a department, bot, thread, project or machine, or to quick decisions. **Group** and **Sort** arrange what is left, with a bot's own threads under it. What you set shows as chips above the list. Reports, snoozed items and History are under **More**. This works on desktop, web and the iPhone. On desktop and web, `F` opens the filter.
- On desktop and web, drag the edge of the list to make it wider or narrower. The app remembers the width.
- Rate a bot's reports to help it decide what to send next.
- When a bot links a question to Messages or Slack, replying there prompts it to check what you settled. An unclear reply leaves the question open.
- Most questions stay out of phone notifications. On a bot's thread, a question left unanswered for an hour stops holding up its other work. <!-- features: urgent-picker-push stale-picker -->

| When an agent needs | You can                                                          |
| ------------------- | ---------------------------------------------------------------- |
| A decision          | Pick one or more options, compare previews or write a reply.     |
| A meeting time      | Edit your availability and draft a reply for review.             |
| A message reviewed  | Review, edit and send a draft with the Comma integration.        |
| A physical task     | Mark it done, with an optional note.                             |
| Access to a service | Complete the sign-in and let the agent resume.                   |
| A PR shipped        | See who opened it, check for blockers and choose how to ship it. |

#### Message drafts

With the Comma messaging integration, agents can prepare drafts for review. Each one opens above the thread's composer, and in the Inbox. Type in it right away, then send, snooze or discard it. Your changes stay on this device until then, also when the agent rewrites the draft meanwhile, and Undo edits brings back the agent's words. The reply box below goes to the agent. On a phone it folds away while you write in the message, and comes back with the keyboard gone. You can take back a send for a few seconds, and one that nobody can confirm is never sent again until you say it did not go out. The card shows the latest message and opens the conversation. After sending, View message shows what went out. Only you can send it: press Send, or reply to the draft in the Inbox with a plain "yes, send it". You can name a change too, like "send it but drop the last line". If the draft or conversation changed since you wrote, or more than 15 minutes passed since you typed it, nothing goes out. Agents are told to leave contracts, negotiations, legal, money and investor letters for the button. <!-- features: comma-drafts -->

</details>

<details>
<summary><strong>Threads and appearance</strong> · Shortcuts, playback, tabs and the pixel forest</summary>

#### Threads

- Pick `/settle` from the slash menu or send it as the whole message. Settled threads appear as individual rows. Unsettle one to return it to its group. <!-- features: settle-command flat-settled -->
- When a thread hits its usage limit, tap to continue on the suggested model or choose another from the arrow beside it. The notice lists models with room and prefers Opus 5.6, then GPT-6.3 Astra. <!-- features: limit-switch -->
- A one-shot thread stays open if it's pinned, still busy or waiting for an answer. <!-- features: one-shot -->
- A tinted title with a small refresh mark, in the list and the open thread's header, means the work has moved on from it. Press the mark to write a new title. In an open thread on a phone, use the title's menu. The text generation model checks the title every five of your messages. <!-- features: title-drift -->
- Use `/q` for open questions and the droplet (`/squeeze`) to look for unfinished work. Codex receives `$q` and `$squeeze` automatically. Nitro offers **Squeeze thread** under **+**. These shortcuts require the corresponding skills to be installed separately. <!-- features: questions-button -->
- Start a thread on a machine you choose and move it into a project later. <!-- features: scratch-machine thread-project-move -->
- Thread rows can show a separate pin, display status as an icon and omit the project label when there's no project. <!-- features: pin-chip compact-status no-project-label -->
- Seek through an audio attachment in chat. <!-- features: audio-seek -->
- Set an ordered fallback list for thread titles and other generated text under **Settings → Threads → Text generation** (defaulting to Gemini Helium → Claude Opus 5.6 → GPT-6.2 Sol) so a rate-limited or unavailable provider automatically falls through to the next model. <!-- features: text-generation-fallbacks -->

#### Sidebar header

The pixel forest follows your local clock on desktop and web. The sun comes up at 6 AM and the moon at 6 PM. Choose **Automatic**, **Day** or **Night** in **Settings → Appearance → Advanced → Sidebar header**. The SproutCode name uses the same type size as the project in the breadcrumb. The browser tab shows the sprout without the app icon's dark tile. <!-- features: branding -->

An underline marks the active view in groups of tabs, including those on Today. <!-- features: flat-tabs -->

</details>

<details>
<summary><strong>Tools for agents</strong> · Search, scheduling and work across projects</summary>

#### Tools for agents

- **Thread search** also covers archived threads, messages from other agents and the answers you gave to questions. <!-- features: fleet-search -->
- **Scheduled tasks** can each name their model and an optional gate script that skips runs unless it exits 0. <!-- features: scheduled-task-model scheduled-task-gate-script -->
- **New thread notices** can go to one thread you pick. <!-- features: new-thread-notify -->
- **Pull requests** can open from a checkout outside the thread's own folder. <!-- features: pr-repository -->
- **Sender device.** Agents can tell which of your devices a message came from. <!-- features: device-sender -->
- **`t3 thread send --mode`** chooses how a message is delivered to a busy thread. <!-- features: cli-send-mode -->
- **Safer tools.** Thread tools reject unknown fields so a typo can't direct work to the wrong thread. <!-- features: strict-thread-target -->

If an agent process crashes mid-task, the server can resume it up to three times. A deliberate stop stays stopped. The resumed agent is told which actions may already have happened. <!-- features: crash-resume server -->

</details>

### License and support

SproutCode is an independent fork without a support channel. For the original app, see [T3 Code downloads](https://t3.codes/download) and the [upstream README](../README.md).

The source code is [MIT licensed](../LICENSE), like the original. The T3 Code name and logos belong to T3 Tools, Inc. See their [trademark policy](../TRADEMARK.md).

<!--
Internal changes, not features. scripts/fork/readme-check.sh reads this list too.
features: unknown-links live-turn-guard auto-update env-name upstream-catalogs mobile-channel apple-speech-skip pairing-hash mock-allowlist antigravity-env-strip fork-default-origin test-harness test-harness-provider-safety
-->
