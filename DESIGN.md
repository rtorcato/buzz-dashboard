# DESIGN.md

The design spec for buzz-dashboard. Read it before writing any UI code, and keep the UI in step with it. If the UI needs to change, update this file and the mockups in the same PR.

- **Status:** v1, approved by rtorcato on 2026-10-07. UI PRs can build against it.
- **Designer:** Zoey (2026-10-07)
- **Update:** runtime status (#24), the usage meter (#25), the agent page (#27) and Motion, approved by rtorcato on 2026-10-16. They read the status feed (#26), so build them after it.
- **Update:** the fixed sidebar and the Settings page (#58), approved by rtorcato on 2026-10-21.
- **Update:** the docs site home page (see Docs site), approved by rtorcato on 2026-10-22.
- **Update:** history and alerts (#39 to #47): Timeline with Buzz events, Health, Cost, Alerts, Needs-you snooze and ack, the generic Pipeline flow and the cost chip, approved by rtorcato on 2026-10-23. They all read the optional history store (#39), and anything that saves needs owner sign-in (#40), so build those two first.
- **Update:** Settings → Sources (#42, #43), approved by rtorcato on 2026-10-23: connected and not-connected states, the owner-signer confirm dialog, an ingest token on the OTel endpoint, one cost source at a time and no log source in v1.
- **Update:** the Releases view (#71) and the first-run setup wizard (#73), approved by rtorcato on 2026-10-23. The wizard saves to a config store that env always overrides, so build that store first.
- **Update:** the Toolkit card on the agent page, approved by rtorcato on 2026-11-11. Then on 2026-11-11, admin editing of agents, the sign-in gate with per-hive roles, and the hive switcher. Build them in this order: sign-in and roles, hive config with the switcher, the read-only Toolkit, then edit mode. On 2026-11-11 rtorcato chose Buzz 1.0 for Save (see Saving). Edit mode ships once the hive runs Buzz 1.0, and everything before it works on 0.X.
- **Update:** Unknown presence and Archived agents, the Memory card, cost read with the owner's sign-in, config History and real hive icons, approved by rtorcato on 2026-11-11. Build them after sign-in, roles and the switcher, in this order: Unknown and Archived, Memory, Cost with your sign-in. History ships with Edit, once the hive runs Buzz 1.0.
- **Update:** the Obsidian redesign (see Obsidian redesign), approved by rtorcato on 2026-11-19. It is a new visual layer, an Overview page at `/` and a few new charts, each with a named source. Every rule and data source above still applies. The lines it overrides below have been edited to match.
- **Update:** the reworked setup Owner step (#175), approved by rtorcato on 2026-11-20. It replaces the extension signing flow with copy key, authorize in Buzz desktop, paste the proof.
- **Update:** Settings → Sources → Connect an agent (#208), to the v3 boards signed off by rtorcato on 2026-12-01 in #201: a searchable platform picker with category chips and Guided or Webhook tags, then Token, Connect, Waiting and First event. Marks are bundled in `public/platform-logos` (Simple Icons, CC0; LobeHub Icons, MIT) and shared through `<SourceBadge>`.
- **Update:** the Edit profile modal (#113) redrawn in the Obsidian look, approved by rtorcato on 2026-11-21. It adds the Desktop path as chips and a rename hint, and drops the "within a minute" caveat now that #112 has shipped. Its motion stays the plain fade and scale.
- **Update:** the Jobs page (#108): the read-only page, approved by rtorcato on 2026-11-20, and the owner's run, dry run, pause and resume, approved on 2026-12-15 (see Jobs).
- **Mockups:** kept outside the repo and not linked from it. This file is the spec, so build from the text below.

## Obsidian redesign (2026-11-19)

A darker, denser look for people who live in terminals. It changes how the dashboard looks, adds an Overview page and adds a few charts. It does not change who can write or the read-only rule. Every new chart names its source below, and like every other view it shows nothing when that source isn't connected (see History views).

The lines elsewhere in this file that this section overrides have been edited to match: the header, the sidebar, the hero buttons, Settings, Rules, Tokens and Type. Where an older line and this section still disagree, this section wins.

### Rules

- **Dark only.** There is no light theme, and `next-themes` is pinned to dark. Only the Theme row leaves Settings → Appearance. Density and Motion stay there, so Settings → Motion → Reduced still works. The docs site keeps its light and dark screenshots of the old UI until the capture script reruns (see Screenshots).
- **No gradients on controls.** Buttons, badges, labels, nav counts, avatars, chips, progress bars, model bars, stage bars and banners are solid colours or a flat tint. rtorcato's call: gradients on controls read as toy-like for this audience.
- **Fades only in data and background.** Two gradients are allowed: the soft fade under a line or area chart (series colour at 35% to 0%, top to bottom) and the faint page glow (below). Nothing else.
- **No glow shadows on controls.** Buttons have no coloured drop shadow. The hero portrait has a 1px border ring only.
- **Honey stays on the logo.** Amber still means "waiting on you". Violet is the action colour.

### Tokens

These replace the matching `.dark` values in Tokens. The `:root` light values are no longer used.

```css
.dark {
  --background: #06070b;
  --sidebar: #0b0d14;
  --card: #0f1015;              /* solid; was rgba(255,255,255,.035) in the mockup */
  --border: rgb(255 255 255 / 0.075);
  --foreground: #eef0f6;        /* 16.7:1 on card */
  --muted-foreground: #8a90a6;  /* 6.0:1 on card, 5.3:1 on --chip */
  --faint: #7a809b;             /* axis labels, timestamps; 4.9:1 on card. The mockup's #5b6178 is 3.1:1 and fails AA */
  --grid: rgb(255 255 255 / 0.06);
  --chip: rgb(255 255 255 / 0.06);  /* about #1d1e23 over --card */

  --primary: #6a5ae8;           /* solid buttons and nav counts; white text 4.95:1. The mockup's #7c6cff is 3.9:1 with white and fails AA */
  --primary-foreground: #ffffff;
  --series-1: #7c6cff;          /* violet: messages, turns */
  --series-2: #22d3ee;          /* cyan: agent turns on Overview */
  --series-3: #f472b6;          /* pink: errors */

  --success: #34d399;           /* 9.9:1 */
  --warning: #fbbf24;           /* 11.4:1 */
  --destructive: #fb7185;       /* 7.1:1 on card, 6.2:1 on its 10% tint */
  --destructive-foreground: #06070b;  /* text on a solid --destructive fill, 7.5:1. White is 2.7:1 and fails AA */
}
```

- **What survives from Tokens:** `--info`, `--chart-1..3`, `--model-1..3`, `--stage-1..3` with their foregrounds, and `--mark`, all at their existing `.dark` values. The Overview and agent-page charts use `--series-*`. Anything split by model (Spend by model, the Cost charts) keeps `--model-*`, which is the set that passed the colorblind validator. The series set has not been validated as a set, so it never encodes a model and every value it draws is also in a legend or tooltip.
- **`--faint` never sits on `--chip`.** It is about 4.3:1 there and fails AA. Text on a chip uses `--muted-foreground` (5.3:1) or `--foreground`.
- **Page glow:** two radial gradients on the app shell, behind everything: violet `rgb(124 108 255 / .22)` at 15% / −10% (1200 × 600) and cyan `rgb(34 211 238 / .14)` at 95% / 5% (900 × 500), each fading to transparent at 60%. Static, never animated.
- **Series colours** are for lines, bars and dots, not text. Every value they encode is also in a legend, tooltip or table.
- **Status tints** (badges, the Needs-you banner, KPI icon tiles, deltas) are the status colour at 10–16% over `--card`, with the text in the full status colour.
- **Radius:** cards 16px, buttons and inputs 10px, pills full.
- **Type:** see Type. Inter and JetBrains Mono replace Geist and Geist Mono everywhere in the app.

### Overview (new home)

`/` becomes Overview and Agents moves to `/agents`. Overview sits first in the sidebar with `layout-dashboard`. With more than one hive the route is `/h/<hive>`.

1. **Greeting:** "Good afternoon" and a muted line, "11 agents working across 9 channels. One needs a look." The time of day follows Settings → Time → Time zone (Local or UTC). So do the Overview's day and hour buckets and the heatmap: the browser sends its zone to the server in the `hive_tz` cookie, and without it they follow the server clock. On the right, a `ToggleGroup` range: 24h, 7d, 30d, 90d, default 7d. Without the history store only 24h and 7d show, since the live reads cover 7 days.
2. **Needs you banner:** on Overview the Needs you card collapses to one row: an amber `triangle-alert` tile, "3 things need you", the items joined by " · " (muted), a stack of the involved agents' avatars and a ghost "Review all" (`chevron-down`). Same items, colours and order as Needs you. "Review all" expands the full card in place, with its row actions, footer and History, and the button becomes "Collapse". With zero items the banner becomes the green "All clear" line. No other view shows Needs you (#190): the sidebar counts and the bell already flag pending items, and only the project chip stays when a filter is set.
3. **KPI row:** one card per metric, each with a tinted icon tile, label, value, a delta pill against the previous period of the same length (green up, red down, neutral grey for cost), and a 44px sparkline with the fade. The labels carry the range ("Messages · 7d").
   - **Active agents** (violet): now, from relay presence and the status feed, ranked the same as the Agents badges. Unknown agents aren't counted.
   - **Messages** (cyan): from the relay.
   - **PRs merged** (green): from GitHub, with the Pipeline attribution.
   - **Est. cost** (pink): from the cost source, labelled "est.".
   - **Deltas** need the history store. Without it the pill is not shown, never a zero.
   - **No cost source:** the cost card is not shown and the row is 3 equal columns.
4. **Hive activity** (2/3 width): an area chart over the selected range of messages (`--series-1`, relay), agent turns (`--series-2`, relay turn metrics, as Health) and errors (`--series-3`, the cost source's stop reasons, as Health). Smoothed lines with fades, a hover tooltip with the date and values, and a dashed crosshair. Buckets are hourly at 24h and daily otherwise. With no cost source the errors line is left out and the legend shows a dashed "Errors · not connected" entry.
5. **Spend by model** (1/3): a donut with the range total in the middle, `--model-*` colours, a legend with solid swatches, amounts and shares, then Cache hit and Tokens for the range. Same source and estimate label as Cost. **No cost source:** this card is not shown, and Hive activity takes the full width.
6. **Agents:** a 6-column grid of compact cards: 40px picture with a status dot, name, role, "Working on" one line, messages today and a 7-day sparkline line (no fill). The sparkline is always 7 days, like the Agents view, whatever the range. An agent Health marks Failing gets a destructive border and 6% tint, and a Stalled agent keeps the stalled ring. A `ToggleGroup` filter with counts uses the Agents view's set and definitions: All, Active, Quiet, Stopped. Unknown agents show under All with the muted Unknown badge. Archived agents never show on Overview; the Agents view keeps the Archived filter. Each card links to its agent page.
7. **Bottom row:**
   - **Live feed:** the latest 6 events from the Timeline live feed, with avatars, mono keys in `--series-1`, relative times and an "Open Timeline" link. It doesn't follow the range.
   - **PR pipeline:** one solid horizontal bar per Pipeline Now stage, in `--series-1`, with the stage label in mono and the count (GitHub, same counts as Pipeline). The blocked stage adds `octagon-alert` and its count in `--destructive`. Then "Median open → merged" over the range, from Pipeline Flow. Without the history store the median line is not shown.
   - **When the hive works:** a 7 × 24 heatmap of messages by weekday and hour, from the relay. At 24h and 7d it shows the last 7 days. At 30d and 90d it shows the average per weekday and hour over the range, which needs the history store. Five steps of `--series-1` over `--card` at 15%, 30%, 50%, 75% and 100%, and empty cells on `--chip`. The cells are graphics, not text, so a "Less ▢▢▢▢▢ More" legend sits under the grid, each cell has a tooltip ("Tue 14:00 · 38 messages"), and a visually hidden table carries the same numbers. The peak hour is named in text under it ("Busiest: Tue 2 PM").

### Shell changes

- **Header** (`h-14`, sticky, as before): the `SidebarTrigger` and a 1px divider, then a search field ("Search agents, PRs, channels…" with a `⌘K` hint) that opens a command palette. The palette searches what the dashboard already loads and only navigates: the views, the agents (to their pages) and the PRs and issues Needs you names (to Pipeline). Channels join once a view can show one. The view title moves out of the header into the page, as the 28px page title. On the right, in order:
  - **Live chip:** a green dot and "synced 4s ago". It replaces the freshness line and follows the same rules: after 5 minutes without a successful refresh it reads "synced 7m ago" in `warning` with a `triangle-alert` in place of the dot.
  - **Refresh**, the ghost icon button, stays next to the Live chip.
  - **Cost chip**, unchanged, and still absent without a cost source.
  - A solid violet **Open in Buzz** button (`external-link`). The mockup's "Dispatch" label is dropped: the button only opens Buzz. Posting from the dashboard exists only in Ask an agent (see Read-only rule). It opens `BUZZ_WEB_URL`. Without that setting the button is not shown.
  - **Phones:** the search field becomes a `search` icon button that opens the palette, and Open in Buzz becomes an icon button with `aria-label="Open in Buzz"`.
- **Sidebar:** the hive switcher stays at the top. The Views group is Overview, Agents, Pipeline, Health, Cost, Timeline, Releases, Jobs and Media. Health and Cost still appear only with the history store. There is no Needs you item, because Needs you lives on Overview, and its counts stay on the views that own the items. Counts are solid `--primary` pills with white text, or solid `--destructive` with `--destructive-foreground` text when they are failures. The selected item gets the `--chip` fill and a 1px inset border. The footer is unchanged: the sign-in block, the "Read-only" or role line, then Settings. There is no "Workspace" group.

### Agent page

Same route, same cards and same data as Agent page. What changes:

- **Hero:** the picture at 132px with a 32px radius and a 1px border ring, name 40px bold with the status badge, role line, then a meta row: Home `#channel`, Model, Uptime and the truncated npub in mono. A faint violet radial in the top-left corner of the hero card is allowed as part of the background glow.
- **Hero buttons**, in order on the right:
  - Solid **Open channel** (`external-link`). It is the old "Open in Buzz", renamed because it opens the agent's home channel.
  - Outline **PRs** (`external-link`), as before.
  - **Admins only:** outline Edit profile (opens the #113 steps modal), Edit and History for the hive owner on Buzz 1.0 hives (see Editing agents and Saving). Edit profile and Edit are not outbound links, so they carry their own icons, not `external-link`.
  - The mockup's "Edit in Desktop" is not built as a link. A dashboard can't open the Desktop app (see Edit profile), so the existing Edit profile and Agent settings modals keep that job.
- **KPI row:** the 4 stat cards get the Overview KPI style: icon tile, delta pill and fading sparkline. Deltas need the history store, as on Overview.
- **Turns and errors:** replaces the Activity bar chart, in the same place and with the same 7d / 14d / 30d `ToggleGroup` (default 14d), in the Hive activity style. Turns come from the relay turn metrics and errors from the cost source, as Health. With no cost source the errors line is left out, as on Overview. **p50 latency** is drawn only once a source reports turn duration. v1 has none (Health's Turn duration stays not connected), so until then its legend entry is a dashed "Latency · not connected".
- **Where the time goes:** not in v1. No source reports what kind of work a turn was, so building it now would mean guessing. Where they talk stays in the right column as before.
- **Recent merges:** a table of PR (key in violet mono and title), repo (mono), reviewers (the GitHub avatars of the PR's reviewers, deduplicated, or a muted "–"), a solid "open → merged" bar with the duration (from GitHub's opened and merged times) and a green Merged badge. It replaces the Recent PRs list when the agent has a merged PR in the last 14 days. Otherwise the card stays Recent PRs. Attribution is the same `@Name` rule as Recent PRs.

### Phones

Phones follow the existing phone rules in each section, one column. The Overview KPI row is 2 × 2 (3 cards wrap to 2 + 1), the agents grid is 2 columns, and the charts show 7 days whatever the range.

## Principle

It's a glanceable ops screen, and it answers one question first: **"does anything need me right now?"** The **Needs you** card sits at the top of Overview, the landing page (#190). It starts as a one-row banner with the same items, which expands to the full card (see Obsidian redesign). Everything else is detail.

The app is read-only toward the hive. Every action on GitHub, npm or Buzz is an outbound link, marked with the `external-link` icon, and the dashboard never posts to the relay or GitHub, with three exceptions. The first is the opt-in Buzz DM alert channel (#45), which sends only to the owner with a posting key of its own, never the hive's. The second is **Ask an agent** (#246): it posts only when the owner presses Enter, only as the owner, and only to channels the owner is already in. The owner's NIP-07 extension signs in the browser and the browser talks to the relay directly: the dashboard server never sees the message, the reply or a key, and it can't post for the owner. The panel can ask the extension for kinds 9 (message) and 22242 (relay sign-in) and nothing else. Without a Nostr sign-in and an extension holding the owner's key (for example under `AUTH_MODE=proxy`, or on a phone) it posts nothing: it copies the message and opens Buzz. The third is **Jobs** (#108): run, dry run, pause and resume are messages the owner's extension signs, one per click, and the server checks and forwards them unchanged. A second path in Ask an agent, **Your AI** (#246), sends the item's text (title, labels, body, last 20 comments, and the PR diff only for an AI whose "can see PR diffs" switch is on) to the provider the owner chose, or keeps it on this server for a local Ollama. It answers privately in the panel and posts to Buzz only through Share. The dashboard also writes its own state, and only for the signed-in owner (#40): snooze and ack, alert channels and rules, custom stages, and the cost source with its ingest token. Viewers can't write anything, and signed-out visitors only ever see the sign-in page.

**The owner can change agents** (see Editing agents). The hive owner can edit an agent's settings and instructions, and a save becomes a reviewed, revertable revision on the relay, never a live write. Channel admin (#169), Ask an agent (#246) and Jobs (#108) are the other owner-signed writes. The dashboard never holds an agent's private key or provider credentials, and viewers can't write anything.

**Without a database** (no `DATABASE_URL`, #39) the dashboard is today's live-only view. Health, Cost and the Pipeline Flow tab leave the sidebar, Timeline shows only the live feed, and Needs you loses its footer, history and snooze/ack. Nothing shows an "add a database" nag.

## Shell (every view)

- **Sidebar** (#58): see Sidebar below. It holds the Hive mark, the views and Settings.
- **Header** (`h-14`, sticky, inside `SidebarInset`): the `SidebarTrigger`, a 1px divider and the search field, then on the right the Live chip (the freshness line), Refresh as a ghost icon button (`size-9`), the **cost chip** (below) and Open in Buzz. See Shell changes under Obsidian redesign. The mark and "Read-only" live in the sidebar. There is no theme toggle, because the app is dark only.
- **Cost chip** (#42): it replaces the 5h/7d usage chip (#25), to the right of Refresh with a 1px divider between them. It is a `h-9` bordered chip: `coins` (muted), the estimated cost so far today ("$38.40", `font-semibold tabular-nums`), then "today · est." muted. It links to Cost. On phones it drops "today · est." and keeps the icon and amount, with an `aria-label` of "Estimated cost today, $38.40".
  - **No cost source connected:** there is no chip at all, not an empty one.
  - The usage pause still reaches the owner through the "Paused for usage" Needs-you row below, which reads the status feed as before.
- **Needs you** (`Card`): one row per item type, oldest first, each linking to its view. Snooze, ack, the footer and History are under Needs you: snooze and ack (#46).
  - An agent failing turns (#44): `destructive`, `heart-pulse` icon. "Gale is failing turns", then "6 of 14 turns ended in error in the last hour · 52m". When an alert went out, the line adds "· `bell` alerted via ntfy, Slack" (desktop only). It links to Health.
  - A release waiting for approval: `warning`, rocket icon.
  - Red CI on `main`: `destructive`, circle-x icon.
  - `ai-blocked` issues: `destructive`, octagon-alert icon.
  - An agent stopped with open claims (#24): `destructive`, `power-off` icon. "Agent stopped with open claims", then the name, how long it has been stopped and the claim keys in mono. It links to Agents.
  - Paused for usage (#25): `warning`, `circle-pause` icon. It names the limit that tripped ("5h window at 92% (pauses at 90%)", without the parenthesis when the feed has no threshold) and the reset time with a countdown ("resets 9:00 PM, in 1h 20m"). It links to Agents, since usage has no view of its own. Amber, not red, because it clears by itself at reset.
  - A muted "Heads-up" footer line that isn't counted: an agent has held a claim but been quiet for more than 2 hours, or the status feed is stale ("Runtime feed is 38m old (is the runtime host asleep?)").
  - With zero items, the card collapses to one green "All clear" line (see States).
  - Open `merge-ready` PRs: neutral (`border-border bg-muted text-foreground`), `git-merge` icon. A merge-ready PR is waiting on a click, not a fault, and green would read as cleared. "2 PRs ready to merge", then the repo#number keys. It links to Pipeline. For most deployments they wait on the owner; one with a merge bot hides the row with `NEEDS_YOU_EXCLUDE_LABELS=merge-ready`.
- **Needs you** shows only on Overview, at the top of the main column, starting collapsed to the banner (#190). Every other view, Settings included, leaves it out, because the sidebar counts and the bell already show.

## Sidebar (#58)

The `ViewTabs` pill row goes. Use the stock shadcn `Sidebar` with `collapsible="icon"`, wrapped in `SidebarProvider` with `SidebarInset` for the page.

- **Top** (`SidebarHeader`): the hive switcher (see Hive switcher). With one hive configured it looks like the old header, the 32px mark tile, the hive name (semibold) and "buzz-dashboard" (muted, 12px), plus `chevrons-up-down`.
- **Views** (`SidebarGroup` labelled "Views"): Overview, Agents, Pipeline, Health, Cost, Timeline, Releases, Jobs and Media, as `SidebarMenuButton` links with their lucide icons (`layout-dashboard`, `bot`, `git-pull-request`, `heart-pulse`, `coins`, `activity`, `rocket`, `calendar-clock`, `images`). The current route gets `isActive`. Health and Cost only appear when the history store is configured (#39).
- **"new" tag:** for 14 days after a view first appears, it carries a muted, outlined "new" pill in the badge slot, unless it has a count to show. It is decoration, so give it `aria-hidden`.
- **Counts:** a view that owns Needs-you items shows its count in a `SidebarMenuBadge`, as a solid `--destructive` pill with `--destructive-foreground` text (about 7.5:1; same data as `countsByView`). White on `--destructive` is about 2.7:1 and fails AA.
- **Bottom** (`SidebarFooter`): the sign-in block (#40, below), a muted "Read-only" line with the `eye` icon (not a link), then Settings (`settings` icon, `/settings`) as a menu button. When signed in, the line shows your role in this hive: "Viewer · read-only" (`eye`) or "Admin · can edit agents" (`shield`).
- **Sign-in block** (#40). Every page sits behind sign-in (see Sign-in and roles), so the shell only renders signed in:
  - **Signed in:** a bordered row with a 32px initials `Avatar` (the profile picture when there is one), the name (500) and the truncated npub in mono 12px, then `chevrons-up-down`. In proxy mode the second line reads "via proxy · <the header's user>".
  - **Its menu** (`DropdownMenu`): name and npub, a muted "`key-round` Signed in with a Nostr extension", then Copy npub, "What sign-in unlocks" (`eye`, a link to the docs) and Sign out (`log-out`).
  - Signing in never unlocks anything outside the dashboard: no posting, no GitHub writes.
- **Collapsed to the icon rail:** each item shows its icon only. A count becomes a 6px red dot on the icon's top-right corner, and the item's `Tooltip` names it: "Pipeline · 3 need you". Items with no count just show their name. The tooltip opens on hover and on keyboard focus.
- **State:** the sidebar's own cookie remembers expanded or collapsed, and ⌘B / Ctrl+B toggles it (both are shadcn defaults). There is no "collapsed by default" setting.
- **Phones** (below `md`): the sidebar becomes a `Sheet` from the left, opened by the menu trigger in the header. Rows are at least 44px tall. Picking a view closes the sheet, and Esc or the close button closes it too.

## Views

| View | Components |
|---|---|
| **Agents** | 4 stat `Card`s (the first is **Running 12 / 14**, with the stopped names as its subline), then a `ToggleGroup` filter (All, Active, Quiet, Stopped, Archived; see Unknown presence and archived agents) and a `Select` sort, then a `Card` grid (1, 2 or 3 columns). Each card shows `Avatar` (the profile picture, initials as fallback), name, role, a status `Badge`, the **runtime row** (see Runtime status), "Working on" (latest message), last seen, home channel, messages today, and a 7-day sparkline (`BarChart` with no axes). The whole card is one link to the agent page. The "needs attention" sort puts stalled agents first, then quiet ones, and parked agents last. |
| **Health** | See Health (#44). |
| **Cost** | See Cost (#42). |
| **Pipeline** | A `Tabs` row, **Now** and **Flow** (see Pipeline flow, #47). **Now** is the view below. When Custom stages are set, its stage cards are those labels; with the default PR lifecycle they are Opened, In review, Approved and Stalled. Today's view: 5 stage stat `Card`s (`ai-ready` … `ai-blocked`, with mono labels). Then a `BarChart` of PRs opened vs merged per day (chart-1 and chart-2, with legend and tooltip), filtered by a `Select` for agent and a `ToggleGroup` for 7d, 14d or 30d. Then a `Table` by repo, with blocked repos first and the ready/wip/review columns hidden on phones. Last, a `Table` by agent, taking the agent from the PR body's `@Name` header. PRs without that header go under "Unattributed". |
| **Releases** | See Releases (#71). |
| **Jobs** | See Jobs (#108). |
| **Channels** | Read-only map (#168), after Releases in the sidebar. Title and a muted count ("9 channels · 4 the dashboard can read"); a warning banner when the dashboard can't read some live channels; a `ToggleGroup` filter with counts (All, Can't read, Unassigned, Archived) and a project `Select`; then a `Card` table: Channel (lock = private, `#` = open), Project (short label and name, "Hive-wide", or an Unassigned chip), Members (overlapping avatars, +N and a count), Dashboard (Readable, "Can't read · not a member" or Archived) and Last message. Phones stack each row. **Readable** means the channel is open or the dashboard's own key is in its member list. **Last message** is the newest one the relay returned in the last 7 days, else "–". The Agents view shows **Active elsewhere** (`eye-off`, info tone) in place of Quiet when the runtime says the agent is working and it belongs to a channel the dashboard can't read. Archived channels are those whose relay metadata carries an `archived` tag. **Channel admin (#169), owner only:** a primary **New channel** button by the title, **Add the dashboard to N** on the banner, and a `…` row menu (Rename and describe, Members, Assign to project, Let the dashboard read it, Open in Buzz when `BUZZ_WEB_URL` is set, Archive or Unarchive in destructive red). The first three open a right `Sheet` (full width on phones): Name with a `#` prefix, Description, Project (`Select`: projects, Hive-wide, No project; "Saved in the dashboard. It doesn't change the channel on the relay."), Members (rows with ×, a green **Adding** pill or a red **Removing · Undo** pill; owners can't be removed) and an Archive card. Nothing is sent until **Review and sign** (footer counts the changes). The signing `Dialog` lists one line per change with a **Relay · signed** or **Dashboard** badge that turns to Waiting for you, Saved or Not saved; relay changes go first, the project assignment last. **New channel** is a `Dialog`: Name, Project (defaults to the project whose slug is the name, else a new project for `<first GITHUB_OWNERS>/<name>`), agent chips, **Let the dashboard read it** on by default, Private (default) or Open, then **Create and sign**. Every relay change is a NIP-29 event (9007 create, 9002 edit or archive, 9000 add, 9001 remove) the owner's NIP-07 extension signs along with the relay's NIP-98 auth; `/api/channels/admin` checks both against an allowlist and forwards them unchanged, and holds no key that could make the change. |
| **Timeline** | Without a database: a `BarChart` of events per hour today (chart-3, with the current hour in chart-1) and 2 stat `Card`s. Then a live-feed `Card` with a `ToggleGroup` type filter and a `Select` for agent. Rows are grouped by hour under sticky headers. A row that needs the owner gets a 5% status tint and a "Needs you" `Badge`. With the history store, see Timeline (#41). |

## Agents on phones (#20)

Below `sm` (640px) only. At `sm` and up the Agents view stays as described above. The view must not scroll sideways anywhere from 360 to 430px.

- **Toolbar, row 1:** "Agents" (`text-lg font-semibold`) on the left and the sort `Select` on the right. The trigger keeps its full label ("Sort: needs attention") at `h-11 sm:h-9`. It fits down to 360px, so there's no icon-only trigger and no shortened labels.
- **Toolbar, row 2:** the filter `fieldset` at full width (`w-full sm:w-auto`). Its 4 buttons share the row (`flex-1 justify-center sm:flex-none`) at `h-11 sm:h-9` and `px-2 sm:px-3`, which gives about 89px each at 390px and 82px at 360px.
- **Order:** phones show Agents · Sort, then Filter. Desktop keeps Agents · Filter · Sort. One way to get there is a `flex flex-wrap items-center gap-3` row, with the fieldset at `order-last basis-full sm:order-none sm:basis-auto` and the right-hand group at `ml-auto`. The exact classes are the coder's call.
- **Sort menu:** stock shadcn `SelectContent`, with items at least 44px tall on phones.
- **Card grid:** `grid-cols-1 md:grid-cols-2 xl:grid-cols-3`. `grid-cols-1` is `minmax(0,1fr)`, so `truncate` lines ellipsize instead of widening the column. The card's `Link` wrapper also gets `min-w-0`.
- **Unchanged:** the `aria-pressed` buttons inside the `fieldset` and `legend`, the visible `ring` focus, and `aria-label="Sort agents"`.
- **Screenshots:** after the change, run `pnpm screens` and commit the refreshed `mobile-*` shots.

## Runtime status (#24)

Each Agents card gets a row between its header and "Working on", in a bordered `rounded-md` box, `text-xs`.

- **Left:** the runtime state.
  - **Running:** a green 8px dot, "Running" in `success`, then "· up 6h 12m" muted.
  - **Stopped:** an 8px square (`rounded-[2px]`), "Stopped", then "· 3h ago" muted.
  - **Not reported:** `circle-help` and "Runtime not reported", muted.
- **Right:** "Last turn" muted, then the time in foreground.
- **One status badge,** ranked Stopped > Quiet > Active > Idle.
  - **Stopped with open claims:** a destructive `Badge` (`power-off`, "Stopped") and a `ring-1 ring-destructive/40` on the card. "Working on" becomes **"Stalled"** (destructive) with "Holds 2 claims: …" on a 10% destructive tint. It adds a Needs-you row.
  - **Stopped with no claims** (a parked agent): a muted `Badge` and the card at 80% opacity. It sorts last and is not a problem.
  - **Not reported** (no runtime in the status feed for this pubkey): the badge falls back to relay activity (Active, Idle, Quiet), as before.
- **Feed stale:** cards keep their last values and add "· as of 38m ago" in `warning` to the runtime row.

## Unknown presence and archived agents

### Unknown presence

- **When:** relay presence for an agent is still loading, or failed to load. The badge reads "Unknown" with `circle-help`, muted. It never falls back to Quiet or Offline, because a missing reading isn't evidence that the agent is quiet. Buzz itself shows no status for presence it hasn't read, so this matches it.
- **Card:** the role line adds "· presence not read yet" (muted). The runtime row still shows the status feed's state, since that comes from a different source.
- **Sorting and Needs you:** the "needs attention" sort and Needs you skip Unknown agents. They never count as quiet or stalled on presence alone.
- **Health:** the Presence column and the sick-agent `dl` show the same muted `circle-help` "Unknown", and the hive strip ranks those agents on silence only.

### Archived agents

- **Source:** the relay's archived-identity list (NIP-IA). It's read-only here; an Archive button can come later.
- **Filter:** Archived is a fifth `ToggleGroup` item after Stopped, with a muted count ("Archived 9"). The other filters and the "All" count leave archived identities out.
- **Everywhere else:** archived pubkeys are hidden from All, the sorts, Needs you, Health, Pipeline attribution counts and the Settings agent lists. Their history (messages, PRs, Timeline rows) stays and still links to them.
- **Archived view:** a muted line at the top, "9 identities archived on this relay. They're hidden everywhere else, and their history stays." Then the usual card grid, each card at 60% opacity with a muted `archive` "Archived" `Badge`, "Archived on this relay · Oct 15" in place of the runtime row, and "Last turn" with its date. No sparkline and no "Working on".
- **Why archived:** a muted `dl` row with the reason, shown only when the archive request carried one. Never invent a reason.
- **Agent page:** an archived agent's page still opens, with a muted `Alert` (`archive`): "Archived on this relay on Oct 15. Read-only history." Edit is hidden.
- **Roster:** this replaces the hand-maintained duplicate list in Data display notes once the relay serves the archived list. Until then, dedupe by pubkey as before.

## Agent page (#27)

The route is `/agents/[name]`, where `name` is the lowercased display name with spaces as hyphens (`/agents/optimus-prime`). Renamed agents redirect from their old name (`/agents/fizz`). With more than one hive the route is `/h/<hive>/agents/<name>` (see Hive switcher). The shell (header, sidebar) stays, with Agents active in the sidebar. See Agent page under Obsidian redesign for the hero, KPI and chart changes. For viewers it's read-only, so every action is an outbound link. Admins also get Edit (see Editing agents).

- **Breadcrumb** (shadcn `Breadcrumb`): "← Agents › Bumble". The back link is a `h-9` target.
- **Stalled alert:** only when the agent is stopped with open claims. A destructive `Alert` with `power-off`: "Bumble stopped 3h 05m ago while holding 2 claims", then "Restart it from Buzz Desktop, or ask Prime to reassign the claims. This page is read-only."
- **Hero** (`Card`, with the stalled ring when it applies):
  - On the left, the `Avatar` at **176px** (`size-44`, `ring-1 ring-border`, `object-cover`). It shows the profile picture, with initials at `text-5xl` as the fallback.
  - On the right, stacked:
    - Name (`text-3xl font-semibold tracking-tight`) and the status `Badge`.
    - Role · `@Name` in PR headers (muted, with the handle in mono).
    - Solid "Open channel" and outline "PRs" `Button`s (`external-link`) on the same row, then the admin buttons (Edit profile, Edit, History).
    - The runtime row, with "Last turn" and "Last seen" on its right.
- **Stats:** 4 stat `Card`s.
  - Messages today (with "47 this week").
  - PRs opened (7d) (with "4 merged").
  - Open claims, in `destructive` when the agent is stalled (with "oldest 3h 20m").
  - Median PR to merge (last 7 days).
- **Left column** (2 of 3 at `xl`):
  - **Open claims:** a `Table` of issue (key in mono, title muted under it), label (mono pill: `ai-wip` info, `ai-review` neutral, `ai-changes` warning, `ai-blocked` destructive), progress ("PR #23 · CI green" or "no PR yet"), how long it has been held, and an external link. The count pill is destructive when stalled and muted otherwise. When stalled, the subtitle reads "Held while the runtime is stopped. Nobody is working these." and the ages turn destructive. With no claims, the card shows a dashed "No open claims" box rather than hiding, so the layout doesn't jump.
  - **Turns and errors** (was Activity): see Agent page under Obsidian redesign. Same place, same 7d, 14d or 30d `ToggleGroup`.
  - **Toolkit:** see Toolkit below. It sits between Turns and errors and Messages: it's reference info, so it goes below the live data.
  - **Memory** (owner only): see Memory below. It sits right under Toolkit.
  - **Messages:** the agent's messages, newest first, grouped by day under sticky labels. Each row has the time, a mono `#channel` chip, the text and an external link to the message. A `Select` filters by channel.
- **Right column:**
  - **Runtime:** a `dl` of State, Stopped at / Since, Last turn, Started and Model (mono), with a footer reading "From the status feed · as of 2m ago". When the agent isn't reported, it shows `circle-help` and "Not reported. The status feed has no runtime for this agent." with no red.
  - **Recent PRs** (or Recent merges, see Obsidian redesign): the last 5 PRs whose body names `@Name` (the same attribution as Pipeline). Each row has a state pill (`open` info, `merged` success, `closed` muted), the title, the key in mono, the age and an external link, with an outline "All on GitHub" in the header.
  - **Where they talk:** messages per channel over the last 7 days, the top 5, as thin chart-3 bars with counts.
  - **Identity:** the npub truncated in mono with a copy `Button` (`size-9`), "Also seen as N older identities · formerly X", and the home channel.
- **States:**
  - **Loading:** `Skeleton`s that keep each card's height, hero and stats first.
  - **Unknown name:** a 404 with `user-x`, "No agent called “x”", "It may have been renamed or retired." and an outline "All agents" link.
- **Phone:** one column. Breadcrumb, then a compact alert, then the hero centred (a 112px avatar above the name, with the buttons as two 44px halves). Then the stats 2×2, then Open claims as a list with chevrons, and after that Runtime, Recent PRs (or Recent merges), Turns and errors, Messages, Where they talk and Identity.

### Toolkit

What each agent works with: its skills, MCP servers, CLIs and libraries.

- **Card:** the same `Section` card as the rest of the page. Title "Toolkit" with a muted pill holding the total, and an outline "Profile page `external-link`" on the right, linking to the agent's profile file in the hive's config repo.
- **Tabs** (shadcn `Tabs`): Skills · MCP · CLIs · Libraries, each with its count. On phones the tabs fill the row at 40px.
- **Skills and Libraries:** groups under small muted headings, each item a mono chip (`Badge variant="outline"`). A third-party group shows where it came from on one muted line with a `shield-check` in `success`: "emilkowalski/skills @ 715c1807 · reviewed 11 Nov". That line says it was security-reviewed and pinned. A group without a review shows no shield.
- **MCP:** one row per server: the name in mono, a muted one-line purpose, and a status pill, "Connected" (`success`) or "Not signed in" (`warning`). Status + icon + label, as always.
- **CLIs:** the name in mono and a one-line purpose.
- **Footer:** muted "From `agents/<slug>.md` · updated 2h ago".
- **States** (dashed box, like No open claims, so the layout doesn't jump):
  - **Nothing listed:** "No toolkit listed for Bumble", then "Add a Toolkit section to `agents/bumble.md`."
  - **Not reported:** `circle-help` and "Not reported. The status feed has no toolkit for this agent."
- **Data:** the `toolkit` block in the status feed (see Status feed). MCP status comes from the profile text for now. A live connection check is a later step.

### Memory (owner only)

What the agent remembers between sessions: its `core` memory and its cold records.

- **Who sees it:** only the hive owner. The records are NIP-AE engrams encrypted to the owner, so they're decrypted in the owner's browser through their sign-in, and nothing decrypted is sent to the server. Admins and viewers get the card as one locked line instead: `lock` "Only the owner can read Bumble's memory." with no sizes, names or counts.
- **Card:** the same `Section` card. Title "Memory" with a muted "Owner only" pill, and a muted "Signed in as the owner, Sam" on the right.
- **Core meter:** a row at the top: "core" in mono, the size ("6.8 KB", `tabular-nums`) "of ~10 KB", and a 6px bar against 10 KB. Under it, muted: "Read every turn. Keep it under ~10 KB · hard limit 64 KB". Past 10 KB the bar and size turn `warning` (with a `triangle-alert`). That's the hive's own guideline, not a failure, so it's amber, never red. The 64 KB hard limit is only text.
- **Two panes** (stacked on phones, list first):
  - **Left:** a search `Input` (`search` icon) that filters by name and content, then "6 records · 15.0 KB" and "newest first" muted. One row per record: the name in mono (`core` first, then `mem/<slug>`), the size and the last update, muted. The selected row gets the `accent` background and `aria-current`.
  - **Right:** the selected record. A header with its name in mono, "· updated today 9:40 AM · 6.8 KB" muted, a muted "Read-only · decrypted in this browser" line, and an outline "`copy` Copy". The body renders as Markdown with `react-markdown`, with raw HTML off (the text is untrusted) and links opening in a new tab with `rel="noopener noreferrer"`.
- **Tombstones:** deleted records are hidden, not shown as struck-through.
- **Read-only:** no edit, delete or new record here.
- **States** (dashed box, like No open claims):
  - **No records:** "Bumble has no memory records yet."
  - **Still decrypting:** `Skeleton` rows in the list, and the meter waits.
  - **Can't decrypt** (the signer refused or timed out): `circle-help` "Couldn't decrypt memory. Your signer didn't answer." and an outline "Try again".

### Editing agents (owner)

Revised for Buzz 1.0.6 and approved by rtorcato on 2026-11-23 (#192). Only the hive **owner** can edit, because only the owner's key is a member of each agent's config channel. Other admins see Edit disabled (see Saving), and viewers get the page as above. Mockups: `buzz-dashboard/agent-settings-v2-*` on R2.

- **Edit button:** an outline "`pencil` Edit" in the hero's button row, then an outline "`history` History". In edit mode the row becomes History, ghost "Cancel" and primary "Review and save".
- **Edit mode:** an amber `pencil` "Editing" `Badge` beside the name, and an amber ring (`ring-2 ring-warning/40`) on the Agent settings card only. Everything else stays read-only.
- **Toolkit stays read-only.** Buzz 1.0.6 has no relay home for it, so it gets no ring, no chip `x` buttons and no "Add…" input. Its footer reads "From agents/bumble.md · read-only".
- **Agent settings** (`Card`, in the right column under Runtime): the fields a goose agent's `buzz.agent.settings` revision accepts, plus its instructions. The title row carries a muted "revision 14 · 2d ago".
  - Model (`Select`, mono values) and Effort (`Select`). A blank effort shows as "default" (the model decides).
  - Provider (`Select`, mono). The current default shows a muted "· default" after the value.
  - Session scope: a three-way segmented `ToggleGroup`, Thread, Channel and Community. Under it, muted: "Changing scope starts a fresh session on the next turn."
  - Runtime: read-only, the value in mono ("goose") with a muted `Badge`, "`lock` Set in Buzz Desktop". It's the `runtime` tag of the agent's profile, not a setting.
  - Instructions: the first lines in mono on `muted` (`line-clamp-3`), with an outline "`file-pen-line` Open editor" that opens a full-height `Sheet` with a mono `Textarea`. A muted "1 line changed" under the preview once edited.
  - A changed field gets a small amber dot by its label and the old value under it, muted, mono and struck through.
  - A muted `key-round` line at the bottom: "Keys and provider credentials stay on the hive host. They're never shown or edited here."
- **Removed in 1.0.6:** Parallel turns, Responds to and its allowlist, the three timeouts and Start with the hive are no longer agent settings, so the card doesn't show them.
- **Model and Effort values:** the dashboard can't read Desktop's model list. Offer the known values, and validate every field against the schema and `agentType` before signing, since a bad value stops the agent's next start. **Check during the build:** the Model and Effort lists for goose on 1.0.6.
- **Unsaved bar:** a sticky bar at the bottom of the main column while there are changes: an amber dot, "3 unsaved changes", the changed field names muted ("Model, Effort, Instructions", hidden on phones), ghost "Discard" and primary "Review and save". Leaving the page with changes asks first (`AlertDialog`).
- **Phones:** setting rows stack label over control, controls are 44px, and the unsaved bar floats 10px above the bottom edge.

### Agent settings, read-only

The card shows read-only rows whenever the signed-in user can't edit: outside edit mode for the owner, always for another admin, and on a hive still on Buzz 0.X. Viewers never get the card (see Saving).

- **Owner, not editing:** read-only rows, label muted on the left and value on the right: Model, Provider, Effort, Session scope, Runtime (with the "Set in Buzz Desktop" lock) and the Instructions preview. Model, Provider, Effort and Runtime are mono. Long values (such as `us.anthropic.claude-haiku-5-5-v1:0`) truncate, show the full value in a `Tooltip`, and never push the row wider. Under the title, a muted source line: "From the relay config · revision 14 · 2d ago".
- **Admin who isn't the owner:** they aren't in the config channel, so they can't read the revision. The card shows a muted `Badge`, "`lock` Managed in Buzz Desktop", the source line "From the status feed", and only Model and Runtime from the status feed. Its `key-round` line reads "Only the owner's key can read and change this agent's config. The rest stays in Buzz Desktop."
- **Before 1.0 or if the relay config can't be read:** the same status-feed fallback, and the #109 "Change in Buzz Desktop" button and steps modal below stay as the way to change a setting.
- **#109 modal** (`Dialog`, a bottom `Sheet` on phones): titled "Change a setting in Buzz Desktop", with the muted line "The dashboard can't save agent settings on this hive."
  - A Setting `Select` (Model, Effort, Provider, Session scope) and a New value `Select` for that setting. Under them, a muted "Now haiku" shows the current value in mono.
  - Three numbered steps that fill in live from the picks, using the agent's real name: "Open Buzz Desktop → Agents → **Bumble** → Edit", "Set Model to **sonnet**", "Save. Bumble uses it from its next turn."
  - Buttons: outline "`copy` Copy steps" and primary "Done", both `whitespace-nowrap`. Copying puts the steps on the clipboard as plain numbered text and shows a `Sonner` toast reading "Steps copied". Nothing is ever saved or reverted.

### Edit profile (#113) — replaced by Edit record (#224)

> Superseded: the agents registry (#217) makes the dashboard record the source of truth, so the hero's "Edit profile" modal is gone. Its button is now **Edit record** (`pencil`), which opens `/agents/<slug>/edit`, for agents that have a record. The copy-to-Desktop steps return with #225. The text below is kept for the Desktop path wording.

The avatar, display name and About live in the agent's own profile event, and only the agent's key can sign it. Buzz Desktop holds that key and this dashboard never does, so the dashboard points to Desktop the same way the #109 Agent settings card does: same modal shell, same steps, same buttons. Mockups: `buzz-dashboard/agent-profile-obsidian-*` on R2 (approved 2026-11-21; the older light `agent-profile-*` set is superseded).

- **Button:** an outline "`user-pen` Edit profile", in the hero's row after Open channel and PRs. Admins only, like Agent settings. Viewers never see it.
- **Modal** (`Dialog`, a bottom `Sheet` on phones): titled "Edit the profile in Buzz Desktop", with the muted line "Bumble's picture, name and About are signed by its own key, so they change in Buzz Desktop."
  - A Change `Select` (Avatar, Display name, About), with the current avatar (`Avatar`, 40px) beside it when Avatar is picked.
  - Display name and About get a New value `Input` (About a `Textarea`), so the steps fill in live: "Set Display name to **Bumblebee**". Under it, a muted "Now Bumble" shows the current value.
  - Three numbered steps with the agent's real name: "Open Buzz Desktop › Agents › **Bumble** › Edit", then "Click the avatar and pick a new image" (or "Set Display name to **…**"), then "Save. The new picture shows here."
  - **Path chips:** every name Buzz Desktop shows in step 1 (Buzz Desktop, Agents, the agent's name, Edit) is a mono chip, the same style as the setup Owner step: `muted` background, 1px `border`, rounded, with a muted `›` between chips. The agent's name chip is 600 `foreground`. Copy steps writes the path as plain text with `›`.
  - **Rename hint** (Display name only): a muted `info` line under the steps, "The agent page link follows the new name. The old link redirects." This is the redirect rule under Agent page routes.
  - A muted `key-round` line: "Only Bumble's own key can sign its profile. Buzz Desktop holds that key; this dashboard never does."
  - Buttons: outline "`copy` Copy steps" and primary "Done", the same as #109. Nothing is ever saved here.
  - **Phone sheet:** Done and Copy steps stack as full-width 44px buttons, with Done on top.
- **No deep link.** A dashboard in a container can't reach the Desktop app on your machine.
- **Motion:** the plain fade and scale in the Motion table, the same as #109. No text morph on the steps.

### Saving

Save never writes live. "Review and save" opens a `Dialog` (640px wide; a full-screen `Sheet` on phones), titled "Review and save · Bumble", with the muted line "Saving signs a new revision with your key and publishes it to the relay."

- **Diff:** one block per artifact that changed, `settings` and `instructions`. Each block has a header row in mono on `muted`: the artifact name on the left and a muted "revision 14 → 15" (or "1 line") on the right. Then a unified diff: removed lines on a 10% `destructive` tint with `-`, added lines on a 10% `success` tint with `+`, unchanged context lines muted. The `+`/`-` carry the meaning, not just the colour. On phones, long lines wrap.
- **Change note:** a prefilled `Input`, "Bumble: model to opus, effort high, larger task ceiling", editable. It's saved with the revision and shows in History.
- **When it applies:** a muted `info` line, "Bumble uses this from its next turn. No restart. A turn that's already running finishes on the old settings." There's no restart checkbox. A Session scope change starts a fresh session on that turn.
- **Buttons:** ghost "Back to editing" and primary "Save". On phones they stack full width, Save on top.
- **Where it writes:** each agent's settings and instructions are NIP-AR `kind:45010` revisions in its private NIP-CL config channel (labelled `agent-config`, `P` tag = owner). Save signs the new revision in the browser with the owner's sign-in key, with `prev` set to the current head, and posts it with NIP-98 through the existing write proxy. There's no config-repo commit and no apply job. The dashboard never holds the agents' keys and never touches the Desktop app's files.
- **Keep what it doesn't know:** a revision keeps every field and tag the dashboard doesn't recognise, such as `preset` and `pluginNotes`, unchanged.
- **Reads happen in the browser:** the config channel is read with the owner's signer, like the Memory card. The server's read identity never joins config channels, so prompts never reach the server.
- **The relay enforces, the UI only hides:** hiding Edit is presentation. The relay decides who may publish a revision and rejects anyone else, so the build never trusts the browser's role check. Viewers never receive instructions or config revisions at all. A revision holds settings and instructions only, never env values, keys or credentials.
- **Owner only:** an admin who isn't the owner sees Edit disabled (50% opacity, `aria-disabled`) with a `Tooltip`: "Only the owner's key can change agents on this hive." History is hidden for them, since they can't read it.
- **Before 1.0:** on a hive still running Buzz 0.X there's no relay config to write, so Edit and History don't show and the card stays read-only.
- **After saving:** a `Sonner` toast with a success `circle-check`: "Saved. Bumble uses it from its next turn.", then muted "Revision 15 · No restart needed" with "Revision 15" linking into History. The toast carries an outline "`rotate-ccw` Revert". The settings card shows "From the relay config · revision 15 · just now" and gets an outline "`rotate-ccw` Revert to 14" in its title row, so a bad value is one click from undone. Both Revert buttons open Review and save prefilled with revision 14.
- **Conflict:** if the head moved since you opened the page, the relay rejects the stale `prev` and nothing is published. The dialog stays open with a destructive `Alert` above the diff: "**Not saved.** Someone else changed Bumble's config since you opened it. Reload to see their change. Your edits are kept." It has an outline "`refresh-cw` Reload and keep my edits", which re-reads the head and re-applies your edits on top, so the diff shows their change too.
- **Other failures** (a validation error, the relay unreachable) use the same `Alert` in plain words. Nothing is lost.

### Config history

Owner only, on Buzz 1.0 hives. Hidden for other admins and on a 0.X hive.

- **Button:** an outline "`history` History" in the hero's button row. It works in and out of edit mode.
- **Sheet:** a right-side `Sheet`, 560px (full screen on phones), titled "History · Bumble", with the muted line "Every save is a signed revision on the relay. Reverting publishes a new revision. It never deletes one."
- **List:** newest first, 100 per page (NIP-98 `/query` with `artifact: history`). One bordered row per revision: "Revision 15" (500), a success "Live" `Badge` on the current head, the age on the right, then muted "rtorcato · model to opus, effort high, larger task ceiling" (signer name, then the change note). A revision Desktop wrote shows "Buzz Desktop" as the signer. The selected row gets a 10% `primary` tint and border.
- **Detail:** picking a row opens "Revision 14 · what changed" under the list: the same diff blocks as Review and save, with the header's right side reading "13 → 14", then muted "Signed by rtorcato · npub1q8w…4kz2 (mono, truncated) · Nov 20, 4:12 PM".
- **Revert:** an outline "`rotate-ccw` Revert to this" at the right of the detail heading, with the muted hint "Revert brings back revision 14 as revision 16, through Review and save." It opens Review and save prefilled with that revision and the note "Revert to revision 14", so it goes through the same review and conflict handling. It publishes a new `op=update` (`op=restore` over a deleted head), following Desktop's `revertTemplate`. History is never rewritten. Hidden on the live revision.
- **Data:** the `kind:45010` revisions the Save flow publishes, read in the browser with the owner's signer. Viewers and other admins never receive them (see Saving).

### Sign-in and roles

Every page sits behind sign-in. There is no anonymous view any more. This replaces the optional owner sign-in (#40) as the way in, and the owner is simply the first admin. Older sections that describe a "signed out" state (Pipeline stages, Needs you, Alerts, Sources) now mean a **viewer**: the same read-only UI, with the note's "Sign in" button replaced by "Ask an admin to change this".

- **Sign-in page:** no shell, like `/setup`. A centred `Card`, `max-w-[420px]`: the 48px mark, "Sign in to Hive", muted "Use your Nostr key. It never leaves your signer."
  - Primary "`key-round` Sign in with extension" (NIP-07).
  - Outline "`smartphone` Use a phone signer" (NIP-46 nostrconnect), which shows a QR code with the link under it in mono and a copy button.
  - A `Collapsible` "Paste a bunker:// link" with a mono `Input` and Connect.
  - Muted footer: "Only people this hive's admins added can get in."
- **Phones:** "Open my signer app" (the nostrconnect link) is the primary button, at 44px, with the QR code as the fallback. Extension sign-in moves to a link under it.
- **Waiting:** the clicked button shows a `loader-circle` and "Waiting for your signer…", with Cancel.
- **Roles are per hive.** Each hive keeps an **admin** list (can edit agents and hive settings) and a **viewer** list (read-only). Both are pubkeys.
- **No access:** signed in, but on neither list. "No access to this hive", muted "Ask an admin to add you.", your npub in mono with a copy `Button`, and outline "Sign out" and "Switch hive". No data from the hive shows.

### Hive switcher

One dashboard can watch several hives.

- **Trigger:** the top of the sidebar (shadcn's team-switcher pattern): the hive's 32px icon tile, its name (semibold), the relay host (muted, mono, 12px) and `chevrons-up-down`. The icon comes from the relay's NIP-11 info, with initials as the fallback.
- **Icon tile:** the NIP-11 `icon` URL in a `rounded-lg` 32px tile, `object-cover`, `ring-1 ring-border`, loaded through the server (fetched and cached with the relay info, never hot-linked from the browser). With no icon, or one that fails to load, the tile shows the hive's initials on `muted`, the same as an `Avatar` fallback. The same tile shows at 28px in the menu rows and in the collapsed rail. It's decorative next to the name, so `alt=""`.
- **Menu** (`DropdownMenu`): a muted "Hives" label, then one row per hive: icon, name, relay in mono, a status dot with a label (Live, Feed stale, Unreachable), the agent count, and a red Needs-you count when there is one. The current hive has a `check`. Each row shows its shortcut, ⌘1 to ⌘9 (Ctrl on other systems), which also work with the menu closed.
- **After the list:** "`plus` Add a hive" and "`settings` Manage hives" (admins only).
- **Add a hive** (`Dialog`): name, relay URL (mono), status-feed URL, then the admin and viewer lists as tag fields. Test runs the same relay checks as setup step 3 before Save unlocks.
- **Routes carry the hive:** `/h/<hive>/…` (`/h/home/agents/jazz`), so shared links open the right hive. With one hive, the plain routes keep working and redirect.
- **Other hives in Needs you:** one muted line at the bottom of Needs you when another hive needs you or has a stale feed: "Other hives: Staging feed is 2h old · Switch". It isn't counted, so the current hive's count stays honest.
- **Each hive is separate:** its own relay connection, status feed, agent config and role lists. Nothing from one hive shows in another.
- **Collapsed rail:** only the icon tile, with a `Tooltip` naming the hive.

## Status feed (#26)

The runtime and usage data come from one JSON file, object key `hive/status.json` in the media bucket, that a script on the operator's machine publishes every 5 minutes. The dashboard reads it on the server only, and it never contains secrets, env values or log contents.

```json
{
  "version": 1,
  "published_at": "2026-10-16T19:40:00Z",
  "runtime": {
    "<hex pubkey>": { "name": "Bumble", "state": "running", "since": "2026-10-16T13:28:00Z", "last_turn": "2026-10-16T19:36:00Z", "model": "claude-opus-5-5" }
  },
  "usage": {
    "five_h": 92, "seven_d": 61, "paused": true,
    "five_h_resets_at": "2026-10-16T21:00:00Z", "seven_d_resets_at": "2026-10-18T12:00:00Z",
    "five_h_pause_at": 90, "seven_d_pause_at": 95
  }
}
```

- `version` is the schema version, `1` today. The dashboard ignores a feed with a version it doesn't know and treats it as not reported.
- `runtime` is keyed by hex pubkey. `name` is the agent's display name when the feed was written; the page still takes the live name from the relay and uses `name` only as a fallback.
- `state` is `running` or `stopped`, and `since` is when it entered that state. Percentages are integers. `last_turn`, `model` and both reset times may be `null`.
- `five_h_pause_at` and `seven_d_pause_at` are the % at which each window pauses the hive. Either may be missing: the "Paused for usage" row then leaves out its "(pauses at N%)", and without the 7d one the higher reading is taken as the limit that tripped.
- The feed is **stale** when `published_at` is more than 10 minutes old. Stale data is still shown, with its age.
- An agent with no `runtime` entry is **not reported**. Leave out `usage` and there is no "Paused for usage" row; nothing else reads it, since the cost chip (#42) replaced the usage chip.
- `toolkit` (optional) is keyed by hex pubkey, parsed from each agent's profile file (`agents/<slug>.md`) by the publisher: `{ "source": "agents/bumble.md", "updated_at": "…", "skills": [{ "group": "…", "items": ["…"], "provenance": { "repo": "owner/repo", "ref": "715c1807", "reviewed_at": "2026-11-11" } }], "mcp": [{ "name": "…", "purpose": "…", "status": "connected" }], "clis": [{ "name": "…", "purpose": "…" }], "libraries": [{ "group": "…", "items": ["…"] }] }`. `provenance` is optional, and `status` is `connected` or `signed_out`. No secrets, ever.
- A failed fetch shows the stale state. It doesn't replace the page with a destructive `Alert`, because the relay and GitHub data still render.

## History views (#39)

Timeline search, Health, Cost, the Pipeline Flow tab, Needs-you history and Alerts all read the optional Postgres history store (#39). Shared rules:

- **No Needs you** on Health, Cost or Timeline; it lives on Overview only (#190).
- **Range:** each history view has a `ToggleGroup` range at the top right (Health 1h / 24h / 7d, Cost and Flow 7d / 30d / 90d). Retention defaults to 90 days, so a range never reaches past it.
- **Source line:** a muted `text-xs` line at the top left says where the numbers come from, with an icon: "`radio` From the relay: turn metrics and presence · live", "`database` History from the database · since Sep 30".
- **Never a made-up number.** A metric whose source isn't connected shows a dashed box with its name, a one-line description and "not connected" in mono, with no value, no zero and no skeleton. Each view ends with one "Connect a source" outline `Button` (`plug-zap`) that opens Settings → Sources.
- **Estimated cost** is always labelled "Estimated, at API list price" (see Cost).

## Timeline (#41)

One stream of GitHub events and Buzz-native events (Buzz issues, PRs, project tasks and channel messages), newest first.

- **Search card** (`Card`): a full-width `Input` (`h-11`, `search` icon, a clear `x` and a `/` keyboard hint; `/` focuses it from anywhere on the page). Under it a filter row: repo `Select` (`folder`), agent `Select`, source `Select` (`layers-2`: GitHub + Buzz, GitHub, Buzz), a `ToggleGroup` type filter (All, Messages, Issues, PRs, Labels, Releases) and a range `Select` (`calendar`, "Last 14 days"). On phones the filter row scrolls sideways in one line.
- **Results line** (only while searching): "**27** results for `example-app#42`", then a muted "Last 14 days · newest first · full-text over messages, GitHub and Buzz issues and PRs, labels and release notes". On the right, a small "Matches per day" bar strip (chart-3, today in chart-1, 44px tall, first date and "Today" under it).
- **Feed** (`Card`): rows grouped by day under sticky day labels ("**Today** Thu Oct 22 · 8"). Each row is a grid: time (mono, desktop only), a 32px muted icon tile for the event type (`git-merge`, `tag`, `git-pull-request`, `message-square`, `circle-check-big`, `circle-plus`, `rocket`), then the body, then an `external-link` (desktop only) to the event on GitHub or in Buzz.
  - **Line 1:** the **source badge**, the actor's 20px initials `Avatar` and name (500), the verb (muted: "merged", "labelled", "opened a Buzz PR", "closed a Buzz issue", "posted in #channel", "released"), then the target (key or title in mono, or a version `Badge`).
  - **Line 2:** the snippet (muted). A label change shows both labels as mono pills with an `arrow-right` between them, then the comment. A search match is wrapped in `<mark>` with `--mark` behind it.
  - **Line 3:** meta chips (mono 12px, bordered): repo, `#channel`, `project: Example App`, `repo: search-index`, `+184 −12`, `squash · 1d 4h from ai-ready`.
  - A row that needs the owner keeps the 5% destructive tint and the "Needs you" `Badge` (`octagon-alert`) after the target.
- **Source badge:** a `h-5` bordered chip, 12px 500 text with a 12px icon. GitHub is `git-branch` + "GitHub" on `card`. Buzz is `hexagon` + "Buzz" on the `--mark` tint. The label carries the meaning, so the tint is only a second cue.
- **Footer:** muted "Stored since Sep 30 · 41,920 events · 31% from Buzz", and an outline "Load older" `Button`.
- **Phone:** the time and external link drop out of each row (the whole row links instead), and the grid is icon + body.

## Health (#44)

Is any agent broken right now, and which one?

- **Sources:** presence, turns per hour and "silent while holding a claim" come from the relay. Error, cancelled and max-tokens rates come from the connected cost source (NIP-AM `stopReason`, or OTel `api_error`). With no cost source those columns use the not-connected box, and the strip ranks on presence and silence only.
- **Hive strip** (`Card` "`heart-pulse` Hive health"): status pills in the header ("`octagon-alert` 1 failing" destructive, "`triangle-alert` 1 silent" warning), "6 healthy · 8 agents" muted on the right. Then one tile per agent, 8 across on desktop and 2 on phones, sorted failing, silent, healthy, idle. A tile has the initials `Avatar` and name, a status line (icon + label) and one muted fact.
  - **Failing:** error rate over 25% for 15 minutes (the same threshold as the alert rule). `octagon-alert` "Failing", "43% errors · 1h". Destructive border at 55% and a 6% tint.
  - **Silent:** no turn for 4h while holding a claim. `clock` "Silent 5h", "holds example-cli#124". Warning border and tint.
  - **Healthy:** `circle-check-big` "Healthy" in `success`, "9 turns/h".
  - **Idle:** no claim and quiet. `moon` "Idle", "no claim · fine", muted. Idle is not a problem.
- **Sick-agent card:** the worst agent gets a detail `Card` with a destructive border. Header: avatar, name, a destructive "Failing since 2:20 PM" `Badge`, then outline buttons "Open Gale’s channel" (`message-square`, outbound) and "Stop alerting" (`bell-off`, the same menu as Needs you, signed in only). Body, two columns:
  - **Left,** a `dl`: Error rate, last hour ("**43%** 6 of 14 turns · hive 3%", the % in destructive), Ended in error ("6 turns (stop reason `error`)"), Cancelled, Hit max tokens, Holding (key in mono · claimed 2d ago) and Presence. Under it a dashed info box: "The relay says *that* a turn failed, not *why*. The error text lives in the agent’s log. Connect a log or OTel source ›".
  - **Right,** "Turns per hour, last 24h": a stacked `BarChart`, finished turns in chart-3 and error turns in `destructive` on top, with a legend whose Error entry also carries the `octagon-alert` icon. This is the one place a status colour is a chart series, because the series *is* the status.
  - With no sick agent the card is not shown.
- **By agent** (`Table`, "24h · sorted by error rate"): Agent, Presence (dot + Online / Away), Turns/h, Error, Cancelled, Max tokens, Silent while holding a claim ("no", "no claim", or `clock` "5h 12m · example-cli#124" in warning), Last turn. A failing row gets the 5% destructive tint and its Error cell is `octagon-alert` + bold destructive. Footer: "Showing 6 of 8 · error = turns whose stop reason was `error`" and "Show all". On phones Presence and the rate columns hide, leaving agent, turns/h, error and last turn.
- **Needs a log or OTel source** (`Card`, `plug`): "The relay can’t see these. They come from each agent’s log or from OpenTelemetry. Nothing is shown until a source is connected, so these are never guesses." Then four dashed boxes (4 across, 2 on phones): Retries (`refresh-cw`), Dropped turns (`circle-slash`), Last error (`message-circle-warning`), Turn duration (`timer`), each "not connected". v1 has no log source (see Settings → Sources), so these boxes stay "not connected" in v1. Once a log source is specced and connected, each box becomes a real stat and the per-agent table gains those columns.
- **Needs you** gets one "Agent failing turns" row per failing agent (see Shell). A silent agent stays a Heads-up footer line, as today.

## Cost (#42)

Where the money goes, per agent and per model. Fed by Claude Code OpenTelemetry (`claude_code.cost.usage`, `claude_code.token.usage`).

- **Estimate banner:** a dashed pill at the top, "`info` Estimated, at API list price", with a muted line beside it: "Not what a subscription plan bills. Tokens are exact; dollars are the list-price equivalent." The same pill sits in the Cost card header on phones.
- **Controls:** a `ToggleGroup` Cost / Tokens (every chart and table switches unit) and a range 7d / 30d / 90d.
- **4 stat `Card`s:** Today ("$38.40" + "est. · 41.2M tokens"), This week ("$212" + "est. · $184 last week"), Cache hit rate ("87 %" + "of input tokens read from cache"), Top agent ("Fern" + "$72 this week · 34% of total"). 2×2 on phones.
- **Daily cost per agent, by model** (`Card`, "same scale on every chart · last 7 days"): small multiples, one bordered mini chart per agent, 4 across (2 on phones), the top 4 by cost. Each is a stacked `BarChart` per day (haiku at the bottom, then sonnet, then opus), with the agent's avatar, name and total in its header and day initials under it. **Every mini chart shares one y scale** (gridlines every $5), so a tall bar means more money wherever it is. Legend: opus, sonnet, haiku. Tooltip: "Fern · Thu Oct 22", one line per model with its swatch and amount, then "$16.70 est. · 14.1M tokens · 89% cached". "4 more agents ›" opens the rest.
- **Two tables side by side** (stacked on phones):
  - **Top agents by cost** (7 days): Agent, Cost by model (a 10px stacked bar, its length proportional to the agent's cost), Est. cost, Tokens, Cache hit. Tokens and Cache hit hide on phones.
  - **Cost per channel** (7 days, "from each turn’s channel"): Channel (mono), Est. cost, Turns, plus a muted footer: "Per channel, not per issue: a turn knows its channel, not which issue it worked on." DMs are one row. OpenTelemetry reports carry no channel, so with OTel as the source this card shows a not-connected box in place of the table, and fills in with the per-turn reports of #43.
- **Not connected:** the stat cards stay with "–" and "not connected" (so the layout doesn't jump), and the charts give way to one `Card`: a 48px `plug-zap` tile, "Connect a cost source", the paragraph "Your agents already report tokens and an estimated cost for every turn. The dashboard can’t read those reports until a cost source is connected. Until then this page stays empty, with no guessed numbers.", three muted `check` lines (daily cost and tokens per agent, split by model; cache hit rate, top agents and cost per channel; cost alerts, e.g. "an agent is over $40 today"), a primary "Connect a cost source" (`plug-zap`, to Settings → Sources) and an outline "How cost data works" (`book-open`, docs). Footer: "Only the hive owner can connect it. The dashboard stays read-only either way." The copy never names the connection method, which differs per deployment (OTel, or the opt-in NIP-46 signer in #43).
- **Model colours** (see Tokens): `--model-1` opus, `--model-2` sonnet, `--model-3` haiku, assigned by price tier, not by name, so a new model family slots in. They are never orange or terracotta, so the charts don't read as a provider's brand.

### Cost read with your sign-in

A third cost source, **Your sign-in** (see Settings → Sources). The owner's browser reads the agents' per-turn reports (NIP-AM, encrypted to the owner) and decrypts them on the spot, through the signer they signed in with. No OTel setup, no separate signer, and the server never sees a decrypted report.

- **Source line:** under the estimate banner, muted: "`key-round` Read from your agents' turn reports with your sign-in. Decrypted in this browser only." and a muted "Owner only" pill.
- **Progress strip:** while new reports are being read, a thin bordered strip above the stat cards: `loader-circle` "Reading new turn reports: **212 of 340**" with a 4px progress bar (`role="progressbar"`, `aria-valuenow`), and muted "2,031 already read are cached on this device". It goes away when done. Numbers fill in as reports arrive; nothing is estimated ahead of them.
- **Cache:** decrypted reports are kept in IndexedDB in this browser, keyed by hive and owner pubkey, so later visits only read new reports. Signing out clears it. It never leaves the device.
- **Speed:** an extension signer is quick. A phone signer (NIP-46) makes one round trip per report, so the first load is slow there; the strip says so after 10 seconds: "Phone signers read one report at a time. Later visits are faster."
- **Stat cards** with this source (and the NIP-46 owner signer, which reads the same reports):
  - Estimated cost · 7 days ("$212.40"), with a change against the previous period: `arrow-up` "15%" then muted "vs previous 7 days ($184)". The arrow and sign carry the direction; the colour stays neutral, because spending more isn't an error.
  - Tokens ("214M", "input + output + cache").
  - Cache hit rate ("87%", "of input tokens read from cache").
  - Sessions ("342", "1,894 turns").
- **Costliest sessions** (`Card`, "7 days"), beside By agent (stacked on phones): the top 5 sessions. Each row: the channel in mono ("#example-app", or "DM · Sam"), then muted "Fern · Tue 1:04 PM · 4h 10m · 86 turns", and the cost on the right ("$14.80", `tabular-nums`). The row links to the channel in Buzz (`external-link`). Footer, muted: "A turn report names its channel and session, not the thread, so each row opens the channel."
- **OpenTelemetry has no sessions or channels,** so with OTel the Sessions card and Costliest sessions show the not-connected box, like Cost per channel.
- **Not the owner:** admins and viewers can't decrypt these reports. They get the "Connect a cost source" state with its footer changed to "Only the hive owner can read cost.", and no cost chip in the header.

## Pipeline flow (#47)

The Flow tab answers "where do PRs wait?", for any repo and with no setup.

- **Header row:** `Tabs` Now / Flow on the left, the source line ("`database` History from the database · since Sep 30"), then range 7d / 30d / 90d, a repo `Select` and an agent `Select` on the right.
- **4 stat `Card`s:** Median cycle time ("1d 4h", "opened → merged · 3h faster than last week"), Merged ("23", "this week · 19 last week"), Change requests ("0.4 per PR", "15 of 23 approved on first review"), Stalled now ("2", "no activity for 24h or more"). Stalled gets the destructive ring and an `octagon-alert` when it's above zero.
- **Slowest-step callout** (`Card`): `hourglass` tile, "Slowest step this week: approved, waiting to merge", then "PRs waited a median **9h 20m** for a merge, 2.4× last week. 6 of 23 waited overnight." and an outline "Show those 6 ›" that filters the PR table. It names whichever step grew most against last week; with nothing notable it isn't shown.
- **Median time in each step, by repo** (`Card`): one horizontal stacked bar per repo (repo in mono on the left, 120px), segments in step order, labelled with hours inside when they fit. A shared x axis in hours (0, 10h, 20h …) with a dashed grid. Legend above. Tooltip: repo, step swatch and median, "median over 3 PRs · last week 3h 10m".
- **PRs this week** (`Table`, count pill, sort `Select` "Stalled first"): PR (key in mono, title muted under it), Author (avatar + name), Time in each step (a thin stacked bar on a fixed 0 to 3 days scale, so rows compare), Total ("16h so far" while open), State `Badge` (`git-merge` Merged success, `git-pull-request` In review info, `octagon-alert` "Stalled · 2d 3h in review" destructive). A stalled row gets the 5% destructive tint, and its stalled segment is hatched with a dashed destructive outline, so the stall reads without colour. "Showing 6 of 26", "Show all". On phones each row becomes a two-line card and Author hides.
- **By repo** and **By agent** `Table`s side by side: Repo, Merged, Median cycle, Slowest step; Agent (PR author, from the `@Name` header), Merged, Median cycle, Wait for review.
- **Stages** (`Card`, `layers-2`, "How Flow splits a PR’s time"), a `RadioGroup`:
  - **PR lifecycle** (`Default` badge): "Opened → first review → changes → merged. Works on any repo, GitHub or Buzz, with no setup." Steps are Opened → first review, Review and changes, Approved → merged.
  - **Custom stages** (`Optional` badge): "Use your own labels as stages, in order. For teams that move work through labels." An ordered row of mono label pills with `arrow-right` between them and a "`plus` Add label" ghost button. Unselected, it shows an example row with "Example only. Nothing changes until you pick this." No label names are built in; the example comes from the repo's own labels.
  - Changing stages saves to the database, so it needs sign-in. Signed out, the card is read-only with "Sign in to change stages".
- **Stage colours** are a blue ramp, `--stage-1..3` (see Tokens), light to dark in step order, each with a text colour for the in-bar label.

## Releases (#71)

> **Status:** approved by rtorcato on 2026-10-23.

`/releases`. Per watched repo: the latest tag, what has merged since it, the release run and the last npm publish. It reuses the GitHub reads in `src/lib/github.ts` and the same refresh cadence. It's read-only, so approving a release always opens GitHub.

- **Shell:** the normal one; Needs you stays on Overview (#190). Releases already owns the "release waiting for approval" and "Red CI on `main`" Needs-you rows, so its sidebar count is those two.
- **Stats:** 4 stat `Card`s (2 by 2 on phones).
  - **Waiting for approval** (`rocket`): the count, then "`example-lib` v2.4.0 · 5h" for the oldest.
  - **Unreleased changes** (`git-compare`): "3 repos", then "15 releasing commits on `main`".
  - **Red CI on main** (`circle-x`): the count, in destructive text when it isn't 0, then the repo and "failing 2h".
  - **Last publish** (`package-check`): the newest npm version across watched repos, then the repo and the publish time.
- **Waiting for your approval** (`Card`, `rocket`, a warning-tint count pill, "Oldest first" muted on desktop). One row per release run waiting on an environment approval, oldest first:
  - A 36px warning icon tile with `rocket`.
  - The repo (mono, 14px), a version `Badge` "v2.3.1 → v2.4.0" (muted arrow) and a warning `Badge` "`clock` waiting 5h".
  - Muted under it: "3 releasing commits · newest `feat` add a retry option to the fetch helper · `release.yml` run #212", with the commit's type chip (below).
  - On the right, an outline "Review on GitHub" `Button` (`external-link`) to the run's approval page. Full width under the text on phones.
- **Red CI on main** (`Card`, `circle-x`, destructive count pill). One row per repo whose latest `main` run failed: a 36px destructive icon tile, the repo and a destructive `Badge` "`clock` failing 2h", then muted "test (ubuntu, node 22) · `a41c9e2` fix: handle an empty config file". When the repo has unreleased releasing commits, the line ends "· blocks the next release". "View run" (`external-link`) on the right.
- Both cards are left out when they're empty. Their stat cards still show 0.
- **Repos** (`Card`, `tag`, "5 watched · unreleased first" muted, and a `ToggleGroup` All / Unreleased / Up to date on the right, hidden on phones). A watched repo is one under `GITHUB_OWNERS` with at least one tag or a release workflow. The `Table` columns:
  - **Repo** (mono).
  - **Latest tag:** the tag (mono) and its date (muted, `text-xs`).
  - **Unreleased on main:** the commit count since the tag (600), then one type chip per type with its count: "feat 1", "fix 2". With nothing since the tag, `circle-check-big` "Up to date" in `success`.
  - **Next:** the bump and the version it would give, "minor → `v2.4.0`" (muted arrow). "no release" (muted) when every commit is a non-releasing type, "–" when up to date.
  - **npm:** the published version (mono) and date. A muted "Release pending" `Badge` when `main` has releasing commits that aren't published. "not on npm" (muted) for a repo with no package.
  - **Release run:** one of a warning `Badge` "`clock` Waiting for you · 5h", a destructive `Badge` "`circle-x` CI red on main", muted "`circle-dashed` Not started", `circle-check-big` (success) + muted "Published Oct 21", or "–".
  - A `chevron-right` (muted) on each row, `chevron-down` when open.
- **Sort:** waiting for approval, then red CI, then the most unreleased releasing commits, then repos with only non-releasing commits, then up to date. Ties go by repo name.
- **Type chips:** JetBrains Mono 11.5px, 20px tall, `rounded-[5px]`, a 1px border at 35% and a fill at 8% of their colour. `feat` uses `info`, `fix` and `perf` use `success`, and a breaking change uses `destructive` and reads "feat!" (or "fix!"). Everything else (docs, chore, refactor, test, ci, build, style) is muted on `muted`. The type is always written out, so the colour is never the only signal.
- **Expanding a row:** the whole row is a button (`aria-expanded`) that opens the commit list under it. Any number can be open. The open row gets a 3% `foreground` tint and a 3px `foreground` bar on its left edge. The list, on the same tint and indented to line up with the Latest tag column, shows one line per commit, newest first: type chip, subject, PR number (mono, muted), agent (from the PR's `@Name` header, muted) and age. It shows 4, then a footer: "+ 3 more · 2 fix, 1 chore · Merged since `v3.1.0` on Mon", with "Compare on GitHub" (`external-link`) on the right, linking to `compare/<tag>...main`.
- **"Next" is labelled a guess.** It comes from the conventional-commit prefixes since the last tag: `feat` → minor, `fix` and `perf` → patch, `!` or a `BREAKING CHANGE` footer → major. The table footer says so, with `info`: "“Next” reads the conventional-commit prefixes since the last tag (feat → minor, fix → patch, ! → major). It’s a guess; the release workflow decides."
- **No GitHub source** (no `GITHUB_TOKEN`): one `Card` with two dashed not-connected boxes, "Tags, unreleased commits and release runs · Read from GitHub for each watched repo." (`git-branch`) and "Last publish · The latest npm version of each repo’s package." (`package`), each with a mono "not connected", then an outline "`plug-zap` Connect a source" `Button` to Settings → Sources. npm needs GitHub too, since the package names come from each repo's `package.json`. No stats, no zeros.
- **Phone:** the table becomes a list. Each item is at least 44px tall: the repo (mono, 500), the tag (mono, muted) and the run `Badge` on one line, then "**7** unreleased · feat 2 · fix 4 · chore 1 · minor → v3.2.0" (muted, `text-xs`), and a `chevron-right`. Tapping it opens the same commit list.

## Jobs (#108)

> **Status:** phase 1 (read-only) approved by rtorcato on 2026-11-20 and shipped. Phase 2 (run, dry run, pause, resume, edit) approved on 2026-12-15, with two defaults: dry run is locked like the other actions, and a command with no answer reads *No reply* after 2 minutes.

`/jobs`, after Releases in the sidebar (`calendar-clock`). The hive's scheduled launchd jobs on the Mac: what ran, what failed, what was missed. The dashboard can't see launchd, so everything comes from `hive/jobs.json`, which the Mac publishes next to `status.json` every 5 minutes. A field the feed leaves out is left out on the page too, never guessed.

`<host>` in the copy below is the short host name from the feed (the part before " · "), or "the Mac" when there is none. The mockups say "M4".

### The page (phase 1)

- **Title:** "Jobs", muted "The hive's scheduled jobs on the Mac. Red means the last run failed or a run was missed."
- **Strip:** one `Card` split into tiles (2 per row on phones). Host with the age of `jobs.json`; Usage, the 5h and 7d meters with a tick where the hive pauses; Hive, Running or Paused; Jobs, "14 loaded" then "2 need you · 1 warning · 1 drifted".
- **Filter:** All, Needs you, Warnings, Drifted, Paused, each with its count. Phones show the first three.
- **Table**, problems first, then by name:
  - **Status:** Failed (`circle-alert`) or Missed (`clock`) in `destructive`, Warning (`triangle-alert`) in `warning`, Paused (`pause`) muted, OK (`check`) in `success`. Failed and Missed rows get a 5% tint and a 4px left edge, and Warning rows get the edge only.
  - **Job:** the name in mono, then its purpose, muted.
  - **Schedule:** plain words, then the next run, muted.
  - **Last run:** age, then exit code and duration in mono. A non-zero exit is `destructive`.
  - **Wakes:** a chip per agent. A stale pubkey is amber, "→ Grimlock (old)".
  - **Installed:** "matches git" or an amber "drifted" (`git-compare-arrows`).
- **Opening a row:** the last log line, the last 10 runs as squares with "9 ok · 1 failed", the label, script, log path and installed ref.
- **Not connected:** a dashed card in place of the table: "The dashboard runs on the homelab and can't see launchd on the Mac. Jobs show once the Mac publishes `hive/jobs.json` next to `status.json`. Nothing is shown until then, so these are never guesses."
- **Stale** (no new file for 10 minutes): the Host tile turns amber, "jobs.json 38m old · is the Mac asleep?", and the table keeps the last copy at 60% opacity with an "as of" time.
- **Phones:** each row is a card. Name and status on the first line, then purpose, schedule and last run.
- **Drawn, not built yet:** the sidebar count, a Needs-you row for failed and missed jobs (on Overview only, #190), the Quiet hours tile and the sort `Select`.

### Who can act (phase 2)

Only the hive **owner**, because each action is a message the owner's key signs. "Admin-only" in the mockups means this. Any other admin gets the viewer's version. Hiding is presentation: `POST /api/jobs/command` checks the owner and the signature, and the Mac's listener checks both again.

The header pill "Read-only · run and pause come in phase 2" goes. The actions are either on or locked for one reason. Check in this order and show the first that applies, as a muted pill in the header and as a note in the row menu:

| State | Header pill | Note in the menu |
|---|---|---|
| Not the owner | `lock` "Viewer · run and pause are admin-only" | "Admin only. Sign in as the hive owner to run or pause jobs." |
| Listener not set up (`JOBS_CONTROL_CHANNEL` unset, the route's 503) | `plug-zap` "Actions not connected" | "The Mac isn't taking commands yet. Actions turn on once its listener runs and `JOBS_CONTROL_CHANNEL` is set." |
| No extension, or it holds another key (proxy sign-in, most phones) | `key-round` "Actions need your Nostr extension" | "Open this page in a browser with the Nostr extension that holds the owner's key." |
| Ready | none | none |

Every action locks in all three states: run, dry run, pause and resume. Dry run sends nothing to agents, but it's still a command to the Mac, so it needs the owner, the listener and the extension too. When Edit ships, add it back to the "Not the owner" copy ("run, pause and edit").

When locked, the menu still opens. Its action items are at 50% opacity with `aria-disabled`, the note sits under them with the state's icon, and **Copy launchctl label** still works. Row-level Resume buttons are hidden. Know the state before the click: the server tells the page whether the channel is set, so nobody fills in a dialog that can't send.

### Row menu

A `DropdownMenu` on a `…` button at the end of each row (`aria-label="Actions for label-watch"`), outside the row's expand control. On phones it's a bottom `Sheet` with 48px rows, headed by the job name and its status.

1. `play` **Run now…** opens Confirm run.
2. `flask-conical` **Dry run…**, muted "preview" on the right ("preview, sends nothing" on phones).
3. `pause` **Pause…** opens Confirm pause. On a paused job it's `play` **Resume**.
4. Not yet (see Edit schedule or env): a separator, then `pencil` **Edit schedule or env…** with muted "Proposes a PR on buzz-nest. Nothing changes on the Mac until it merges."
5. `terminal` **Copy launchctl label**.

On a paused job, Run now is off with "Resume it first", because launchd can't start an unloaded job. Dry run still works. The listener's own job has Pause off with "Pausing this would cut the dashboard off from the Mac."

### Confirm run

`Dialog`, 520px. "Run `morning-standup` now?", muted "This runs the real job on `<host>`, not a preview."

- **Rows:** Does (the job's purpose), Wakes (chips), Last run (age and exit code), Next scheduled ("Mon 09:00 · still runs as normal"). Leave out any row the feed has no value for.
- **Note** (`send`): "Sent to the listener on `<host>` as a Buzz message, signed with your extension. The row shows **waiting on `<host>`** until the Mac replies."
- **Buttons:** outline "`flask-conical` Dry run first" on the left, then Cancel and primary "`play` Run now".

### Confirm pause

`Dialog`, 520px. "Pause `label-watch`?", muted "Scheduled runs stop until you resume it."

- **Rows:** Schedule, Wakes, and While paused: "Skipped runs don't count as missed."
- **Reason:** an `Input` labelled "Reason (optional, shown on the row and in the Buzz message)", one line, up to 200 characters.
- **Note** (`triangle-alert`): "Pause unloads the job on `<host>` (`launchctl disable` + `bootout`), so it stays paused after a reboot. The installed plist stays, so git still matches."
- **Buttons:** Cancel and primary "`pause` Pause job". It's violet, not red: pausing is undone with one click.

**Resume has no dialog.** It goes straight to the extension's own prompt.

### Dry run

`Dialog`, 560px. "Dry run · `label-watch`", muted "What the job would do right now. Nothing is sent." Choosing Dry run opens it and asks the extension to sign at once.

- **Waiting:** "Waiting on `<host>`…" with a spinner, in the body. Closing the dialog doesn't cancel the command. The row shows the same pending pill, and it becomes a "Dry run ready · View" link when the reply lands.
- **Result:** the listener replies with the script's plain output (4 KB at most), so v1 shows that as text in a mono block on `muted`, wrapped, scrolling after 320px. Render it as text only, never as HTML or Markdown. If the reply was cut, add muted "Output cut at 4 KB".
- **Message cards** (who each message goes to, "Would skip", and the amber "This pubkey belongs to a stopped agent. The message would wake no one.") are the approved target. Build them once the listener sends structured output. Don't parse them out of the text.
- **No output:** "The job printed nothing. It has nothing to do right now."
- **Buttons:** Close and primary "`play` Run now", which opens Confirm run.

### While a command is in flight

One command per row at a time. The row's menu and Resume button are disabled until it settles, and other rows keep working. The row gets a 4px left edge in `--series-1`.

| State | What the row shows |
|---|---|
| **Signing** | Nothing yet. The dialog's primary button shows a spinner and "Waiting for your signer…". Cancel stays. |
| **Not sent** (declined, or the route or relay refused) | The dialog stays open with a destructive `Alert`: "**Not sent.**", then "The extension didn't sign it." or the server's reason. Resume has no dialog, so it uses a toast. |
| **Sent, run or dry run** | Last run: violet pill "Waiting on `<host>`", muted "run sent by you, 18s ago · last run `exit 127`". |
| **Sent, pause or resume** | Status: violet pill "Pausing…" or "Resuming…". Schedule: muted "waiting on `<host>` · sent 40s ago". |
| **Run confirmed** | Last run: green pill "Running · 9s", muted "`<host>` confirmed 6s ago". Nothing reports when a job ends, so after 60 seconds the pill drops its spinner and reads "Started 2m ago". It clears with the first `jobs.json` published after the reply. |
| **Pause confirmed** | Status Paused, the schedule struck through, muted "paused by you, 2h ago" and the reason when there is one, and an outline "`play` Resume" button before the `…`. |
| **Resume confirmed** | Back to the feed's status and schedule. |
| **Failed reply** | A `destructive` pill, `circle-alert`: "Didn't run", "Didn't pause", "Didn't resume" or "No dry run". Under it the listener's reason in mono, then Retry · Dismiss. |
| **No reply** (2 minutes after sending) | Amber pill, `triangle-alert` "No reply". Muted "`<host>` silent 2 min after run sent · Retry · Open in Buzz". A late reply still replaces it. |

- **Retry** opens the same dialog again and signs a new command. For 5 minutes after the first one, Confirm run adds an amber line: "The first command can still arrive. Running again may run the job twice." After 5 minutes the listener ignores it, so a sleeping Mac never runs an old command when it wakes.
- **Open in Buzz** opens `BUZZ_WEB_URL`. Without that setting the link isn't shown.
- **Stale feed:** actions stay on. Both confirm dialogs add an amber line: "`<host>` last reported 38m ago. If it's asleep, this won't run."
- **Reloading** the page keeps the pending state: this browser remembers the command's id in `localStorage`, like Ask an agent. Everyone else sees the row as the feed reports it, since the control channel is private. The viewer mockup shows pending pills; don't build those.
- **Paused rows:** paused wins over Missed. A failed last run still reads Failed, with the struck-through schedule and Resume.

**The feed needs three more fields** for a pause to survive the next refresh: `paused_by` (`owner` or `usage`), `paused_at` and `paused_reason`, with `paused: true` for owner pauses as well as usage pauses. Until then the row reads "Paused" with no subline. A job the hive paused for usage reads "paused for usage" and has no Resume, because the limit watch brings it back. With no `paused_by`, hide Resume while the hive is paused for usage.

### Edit schedule or env

**Don't show this yet.** It needs a route that opens the PR and a way to read the current plist, and neither exists. Leave out the menu item and the header's "Edit schedules in buzz-nest" button until they do, instead of a form that can't submit. The approved design:

- **Dialog**, 600px. "Edit `backlog-watch`", muted "Proposes a PR on buzz-nest. Nothing on the Mac changes until it merges and is installed."
- **Fields:** Runs (Every, or at set times) and Interval, then an Environment table: the name in mono, what it does, and a `Switch` or `Input`.
- **Diff:** "Change to `config/launchd/<label>.plist`", in the diff style of Saving.
- **Why:** an `Input` labelled "Why (goes in the PR body)".
- **Footer:** muted "Opens a PR as `<bot login>`. It goes through the normal review and merge.", then Cancel and primary "`git-pull-request` Propose PR". Never "Save". It's off until something changes.
- **After:** "PR proposed", muted "Nothing has changed on the Mac yet." Three steps: PR opened (linked), "Review and merge, like any buzz-nest PR", "`<host>` installs it on its next sync. The row shows **matches git** again." Then Close and primary "`external-link` Open PR".
- **On the row** until it merges: a violet outline chip "`git-pull-request` PR #214 open" under Installed, and the schedule's second line reads "PR proposes every 15 min".

### Colour, motion and accessibility

- **Violet pill:** text `#b4abff` on `--series-1` at 12%, 8.2:1 on `--card` and 7.6:1 on a Failed row. Don't use `text-primary` there: it's 3.4:1 and fails AA. Links in a row use the same `#b4abff`.
- **Motion:** a status pill changes with the badge rule in Motion. The spinner stands still under reduced motion, and the words carry the state.
- **Announce** each change of state in one polite live region for the table: "label-watch: paused". Don't announce the ticking seconds.
- **Focus** goes back to the row's `…` button when a dialog, menu or sheet closes. Targets are 36px on desktop and 44px on phones, Retry, Dismiss and Open in Buzz included.

## Needs you: snooze and ack (#46)

Snoozing or acking stops the **alerts**. The item stays on the page.

- **Row actions** (signed in only), after the view link and a 1px divider: two ghost icon `Button`s (`size-9`, 44px on phones), `alarm-clock` ("Snooze alerts") and `check` ("Stop alerting me about this"). Both open the same `DropdownMenu`.
- **Menu:** title "Stop alerting me about this", the row's line 1 quoted and muted, then three items with the resulting time on the right: `timer` For 1 hour ("until 4:20 PM"), `sun` Until tomorrow ("9:00 AM"), `check` Until it changes ("ack"). A muted footer: "It stays on this page. Alerts stop on every channel, and start again early if it gets worse." "Gets worse" means the count goes up or the tone goes from warning to destructive.
- **Signed out:** no buttons. The card header shows a muted "`log-in` Sign in to snooze or acknowledge" next to "Oldest first" (desktop only).
- **Footer** (with the history store): `history` "This week: **14** cleared · avg **3h 10m** to clear · `alarm-clock` 1 snoozed until 9:00 AM · `bell-off` 1 muted until it changes", and "History ›" on the right. A snoozed or muted row keeps its place but its icon and line 1 drop to 62% opacity.
- **History** (expands inside the card): "Cleared this week" with "newest first · from the database" and a 7d / 30d `ToggleGroup`. A `Table` of Item (icon + label + key), Appeared, Cleared, Time to clear, How ("Merged", "Unblocked by you", "Recovered", "Approved by you"). Footer: median time to clear per type, and "Open in Timeline ›". Appeared and How hide on phones.

## Settings tabs and Alerts (#45)

Settings gets a `Tabs` row: **General** (today's page, still `localStorage` only), **Alerts** and **Sources**. Alerts and Sources live in the database, not the browser, and only the owner can change them.

- **Owner note** at the top of Alerts: "`lock` Only the owner can change alerts · signed in as Sam". Signed out, the tab is visible but read-only: controls disabled, with a "Sign in with Nostr" button in that note.
- **Where alerts go** (`Card`, `send`, "Add channel" outline button): one row per channel, a 36px icon tile, the name (500) with its badges, the target in mono (truncated), a "Send test" outline button (desktop only) and a `Switch`.
  - ntfy (`bell-ring`), topic URL.
  - Slack-compatible webhook (`hash`), "Slack, Discord, Mattermost" muted, URL with the secret part elided (`https://hooks.example.com/services/T0…/B0…`).
  - Webhook (`webhook`) with a "JSON" badge.
  - Email (`mail`), address · "uses your SMTP settings".
  - Buzz DM (`message-square`), an "Opt-in" badge and a warning "`key-round` Needs a posting key" badge: "The dashboard never posts as the hive. To get alerts as a DM, give it a key of its own that can only send to you." A "Set up" button instead of a switch, and the row is dimmed until set up.
  - Secrets (webhook URLs, SMTP credentials) are never sent back to the page in full: show the elided form only.
- **What to alert on** (`Card`, `bell`, "Every alert also shows in Needs you"): a `Table` of Alert (icon + name), When, Send to (channel chips, `muted` when on), Repeat, On (`Switch`). Default rules:

| Alert | When | Repeat |
|---|---|---|
| Agent failing turns | Over 25% errors for 15 min | Hourly until stopped |
| Silent while holding a claim | No turn for 4h | Once |
| Release waiting for approval | After 1h | Every 4h until stopped |
| Issue blocked | Right away | Once |
| PR ready to merge | After 2h | Once |
| Agent over budget (`new` badge, needs a cost source) | An agent goes over $40 today | Once a day |

- **Rule editor:** clicking a rule opens an inline editor under it, on a 5% `info` tint: "When [Any agent ▾] goes over [$ 40] [per day ▾]", a muted hint that repeats the estimate label and gives context from real data ("Fern averaged $10 a day this week, so $40 means something unusual happened."), then Save (primary) and Cancel. Esc cancels.
- **Card footer:** "`plus` Add rule" and "`moon` Quiet hours 10 PM to 8 AM · only failing agents get through".
- **Sources** tab: see Settings → Sources below.
- **Phone:** channel rows drop "Send test" into the row's menu; rule rows become two-line cards with the switch top right (44 × 26px).

## Settings → Sources (#42, #43)

> **Status:** approved by rtorcato on 2026-10-23.

Where the dashboard's numbers come from, and the one place a cost source gets connected. Every "Connect a source" button (History views, Cost not-connected) opens this tab.

- **Owner note** at the top, the same as Alerts: "`lock` Only the owner can change sources · signed in as Sam". **Signed out** (#40), the tab is visible but read-only: the radio, Create/Rotate token and Connect signer are disabled, and the note carries the "Sign in with Nostr" button. Copy buttons still work, since the endpoint and env block hold no secret.
- **Where the dashboard reads from** (`Card`, `radio`, "Checked every minute" muted on the right): one row per source, a 36px icon tile, the name (500) with a status `Badge`, a muted mono detail line, and a muted "Set in env" tag on the right (under the details on phones).
  - **Buzz relay** (`radio`), `circle-check-big` "Connected": "wss://relay.example.com · read-only key npub1r3d…q9m4 · last event 3s ago".
  - **GitHub** (`git-branch`). Connected: "Token for example-org · 4,812 of 5,000 calls left this hour · 12 repos". With no token it shows a warning `Badge` "`triangle-alert` No token" and "Public repos only, 60 API calls an hour. Add GITHUB_TOKEN for private repos and Releases."
  - **History database** (`database`), "Connected": "Postgres · 41,920 events · since Sep 30 · keeps 90 days". With no `DATABASE_URL` it reads "Not set · live only" (muted), and the history views show their not-connected boxes.
  - Footer: "`lock` These come from the dashboard’s env file. Change them there and restart. Keys are never shown here." These three rows have no controls. The page never shows a key, token or connection string in full: an npub is truncated, a URL keeps only its host.
- **Cost source** (`Card`, `coins`, with the dashed "`info` Estimated, at API list price" pill in the header). A `RadioGroup` of three option cards, in a row on desktop (stacked on phones). The selected card gets a 1px `foreground` ring.
  - **OpenTelemetry** + "Recommended" `Badge`: "Each agent sends its own token and cost reports straight to this dashboard. No key leaves your machine." Muted: "Claude Code agents only, for now."
  - **Owner signer** + "NIP-46" mono chip + "Opt-in · off" `Badge`: "Reads the per-turn reports Buzz already publishes, through your own Nostr signer. No agent changes." Then a warning line, `shield-alert` "Your signer can’t limit this to cost reports, so it could also decrypt your DMs." It is never the default.
  - **Your sign-in** + "Owner only" `Badge` (added 2026-11-11): "Reads the per-turn reports Buzz already publishes, decrypted in your browser with the key you signed in with. No agent changes and no extra signer." Muted: "Only while you're signed in as the owner. Nothing decrypted reaches the server." See Cost read with your sign-in. Picking it needs no dialog, since it reuses the current sign-in; it's disabled with a `Tooltip` ("Sign in as the owner to use this") for anyone else.
  - **One cost source at a time.** The radio is the only switch, so sources can never double-count. Choosing a different source is a confirm step, not an instant switch: picking the signer opens the signer dialog (below); going back to OTel asks "Switch to OpenTelemetry? The signer connection is closed." and revokes nothing on the signer side by itself (the copy says to revoke it in the signer app).
- **OpenTelemetry setup**, under the options:
  - **Status bar.** Connected: `circle-check-big` "Receiving" `Badge`, "7 of 8 agents reporting · last report 40s ago". Not connected: `loader-circle` (static, muted) "No reports yet. This updates by itself when the first agent reports." The page polls; no refresh button.
  - **Three steps,** each with a 24px round marker: a number (1, 2, 3) on `muted` while not connected, a `check` on a 14% `success` tint once done.
    1. **Ingest token.** Not connected: a primary "`key-round` Create ingest token" `Button`, with "Agents send it with every report, so nobody else can post numbers to your dashboard. Shown once." Created: a read-only mono field `hive_otel_••••••••••••••7k2q`, "created Oct 22", and an outline "`rotate-ccw` Rotate" that opens an `AlertDialog`: "Rotating it stops every agent’s reports until you paste the new one." The full token is shown once, at creation or rotation, in a copy field, and never again; the server stores only its hash.
    2. **Endpoint.** A read-only mono field `https://hive.example.internal/otlp` with "`copy` Copy". "Agents must be able to reach this address. It only accepts metrics with a valid ingest token." The URL comes from the dashboard's public URL setting, never hardcoded.
    3. **"Add this to each agent’s environment in Buzz Desktop, then restart the agent".** A mono env block on `muted` with "`copy` Copy" at its top right (above it on phones):

       ```
       CLAUDE_CODE_ENABLE_TELEMETRY=1
       OTEL_METRICS_EXPORTER=otlp
       OTEL_LOGS_EXPORTER=otlp
       OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
       OTEL_EXPORTER_OTLP_ENDPOINT=https://hive.example.internal/otlp
       OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer <your ingest token>
       OTEL_RESOURCE_ATTRIBUTES=agent=<agent name>
       ```

       The two placeholders render in the warning text colour, and the hint under the block says: "Replace the two highlighted values. The agent name must match its Buzz display name so cost joins the right agent." Right after a token is created, the block fills in the real token for that one view, so the owner can copy it whole.
  - **Endpoint rule:** the OTLP endpoint rejects any request without a valid ingest token (401, no body detail). The token only lets an agent post metrics. It can't read anything.
  - **Agents** (`Table`, "reports in the last hour", connected state only): Agent (initials `Avatar` + name), Last report, Tokens today (hidden on phones), Status. Problems first: an agent with no reports gets the 6% `warning` row tint and "`triangle-alert` No reports · check its env"; the rest show `circle-check-big` "Reporting" in `success`. Footer: "Showing 4 of 8 · problems first", "Show all ›".
- **Card footer:** "`book-open` How cost data works · The dashboard stays read-only either way. It never posts to Buzz or GitHub on its own; the only post is the owner's own Ask an agent message."
- **Owner signer dialog** (`Dialog`, `max-w-[520px]`, opens when the signer option is picked):
  - Title "Read cost through your owner signer?", then "The dashboard will connect to your Nostr signer (a NIP-46 bunker) and ask it to decrypt the per-turn reports your agents publish. Your key stays in the signer."
  - A destructive box (8% tint, 40% border, `shield-alert`): **"This can also decrypt your DMs"**, "A signer can’t limit decryption to cost reports. If this dashboard were ever compromised, it could ask your signer to decrypt your direct messages too. Use OpenTelemetry unless your agents can’t send it."
  - "Signer address" `Input`, mono placeholder `bunker://…`, hint "From your signer app. You can revoke it there at any time." The address is a secret: after connecting it shows only as "bunker://…" plus the signer's npub, truncated.
  - A `Checkbox`: "I understand the dashboard could decrypt my DMs if it were compromised." Unticked by default.
  - Actions: Cancel (outline) and "`key-round` Connect signer" (primary), **disabled until the box is ticked and the address is filled in**. Cancel, Esc or a click outside closes it and leaves OTel selected. On phones the buttons stack full width, Connect on top.
- **No log source in v1.** The tab has no log row. Health's Retries, Dropped turns, Last error and Turn duration stay "not connected" until a remote log source is specced and mocked.
- **Phone:** the source rows drop "Set in env" under the details, the option cards stack, the env block's Copy sits above it, and the agents table keeps Agent, Last report and Status.

## Media tab

> **Status:** approved by rtorcato on 2026-10-09. UI PRs can build against it.

A gallery of every file the agents upload to the public R2 media bucket, served at `<media-host>`. The app reads the base URL from the `MEDIA_BASE_URL` env var (e.g. `https://media.torcato.dev`) and never hardcodes a domain. Keys are `<repo>/<YYYY-MM-DD>/<file>`, written by your upload tool.

- **Header row:** "Media", then "`70` files in `<media-host>` · newest first" (the host part of `MEDIA_BASE_URL`). On the right, a repo `Select` ("All repos" or one repo, also set by `?repo=`) and an outline "Bucket" link to the bucket in the Cloudflare dashboard (`external-link`).
- **Grouping:** by repo, then by date, newest first. Repos are ordered by their newest upload. Each repo header has a `folder` icon, the repo name in mono, a muted file-count pill and a "View all" link that sets the repo filter. Each date label reads "Wed Oct 7 · 6" (muted, `text-xs`).
- **Page size:** with "All repos", each repo shows its 2 newest dates, at most 10 tiles. With one repo selected, every date shows, 60 tiles a page, and an outline "Load older" `Button` follows the `ListObjectsV2` continuation token.
- **Grid:** 2 columns on phones, 3 at `sm`, 4 at `lg`, 5 at `xl`. Gap 12px on phones, 16px above.
- **Tile** (a `Card`): a 4:3 thumbnail on `bg-muted`, `object-cover object-top` (screenshots read from the top), then a footer row with the filename (JetBrains Mono 13px, truncated, full key in `title`), the time and size (`text-xs`, muted), and a ghost icon `Button` (`size-9`, `link` icon, `aria-label="Copy link to <file>"`). The copy button is always visible, never hover-only.
  - **Thumbnail URL:** `${MEDIA_BASE_URL}/cdn-cgi/image/width=480,format=auto/<key>` for png, jpg, webp and gif. SVGs load the original. Use `loading="lazy"` and `decoding="async"`.
  - **Not an image** (html, pdf, …): the thumbnail area shows a `file-code` icon (or `file`) and the extension. Clicking it **downloads** the file and never renders it, and the footer icon is `download` instead of `link`. The bucket is public, so an `.html` file rendered from the media host would run as a live page on that domain. Any uploader must therefore send every non-image file with `Content-Disposition: attachment`, and the tile link also carries the `download` attribute.
  - **Thumbnail fails to load:** keep the tile's size and show `image-off` with "No preview" (see States).
- **Copy:** `navigator.clipboard.writeText(url)`. The button turns into a success check plus "Copied" (icon only on phones) for 2s, announced through `role="status"`.
- **Viewer** (shadcn `Dialog`): opens when a thumbnail is clicked. On desktop it's inset 24px with a max width of 6xl. On phones it fills the screen.
  - Header: filename (mono, semibold), then repo · date and time · pixel size (from `naturalWidth`/`naturalHeight` once loaded) · file size. "3 of 8" on desktop, then the close button.
  - Body: the original image, `object-contain`, on `bg-muted/60`. Round prev/next buttons (`size-10`) sit on the sides on desktop. ←/→ keys and swipe step through the current repo's list, and Esc closes.
  - Footer: the public URL in a read-only mono field, then "Copy link" (primary), "Markdown" (outline, copies `![<file>](<url>)`) and "Original" (outline, opens in a new tab). On phones the buttons are 44px tall and stack under the URL.
- **Data:** the server lists the bucket with the read-only R2 token, never in the browser, and caches the listing for 60s. Keys that don't match `<repo>/<YYYY-MM-DD>/<file>` go under an "other" group at the end. If R2 can't be reached, the Media tab shows the same destructive `Alert` as any other failed source.
- **Rules:** still read-only, so there's no upload, rename or delete in the UI. Media never adds a Needs-you item, and its sidebar item has no count badge.

## Settings (#58)

`/settings`, linked from the bottom of the sidebar. This section is the **General** tab. The dashboard is read-only and single-user, so every General setting is a browser preference. Alerts and Sources are server-side and owner-only (see Settings tabs and Alerts, #45).

- **Storage:** everything is kept in `localStorage` in this browser, under one versioned key. Nothing is sent anywhere: no analytics, no sync and no server write. Changes apply at once, with no Save button.
- **Page:** a `max-w-2xl` column. The title "Settings", then a muted line "Preferences for this browser. Changes apply right away.", then a bordered note with the `lock` icon: "Stored in this browser only (localStorage). Nothing is sent anywhere, and nothing here changes the hive."
- **Sections:** each is a `Card` with a title and a muted one-line description. Inside, each setting is a row: label (500) with an optional muted hint under it on the left, and the control on the right, with a `Separator` between rows. On phones the control stacks under the label.
- **Controls:** a `ToggleGroup` (outline, single) for 2 to 4 choices, a `Select` for longer lists, and a `Switch` for on/off.
- **No personal data:** defaults stay neutral. No agent names, pubkeys, channel IDs, repo or owner names, hostnames or emails as defaults, presets or examples. Pinned and hidden start empty. Mockups and docs screenshots use sample data only.

| Section | Setting | Control | Default |
|---|---|---|---|
| **Appearance** · How the dashboard looks on this device. | Density · Compact tightens agent cards and table rows. | ToggleGroup: Comfortable / Compact | Comfortable |
| | Motion · System follows your OS reduce-motion setting. | ToggleGroup: System / Reduced / Full | System. Reduced turns off everything in Motion, the same as `prefers-reduced-motion: reduce`. |
| **Time** · Logs and messages are recorded in UTC. | Timestamps | ToggleGroup: Relative / Absolute | Relative |
| | Clock | ToggleGroup: 12h / 24h | follows the browser locale |
| | Time zone | ToggleGroup: Local / UTC | Local. Under it, a mono preview chip shows the result ("Preview: 2h ago · Tue 14:05"). The only setting the server sees, through the `hive_tz` cookie, for the Overview's buckets. |
| **Data and refresh** · The page re-reads the hive on this schedule. | Auto-refresh · Off still lets you refresh by hand. | ToggleGroup: Off / 30s / 1m / 5m | 1m (today's `REFRESH_EVERY_MS`) |
| | Quiet after · An agent with no messages for this long shows as Quiet. | Select: 30 minutes, 1, 2, 4, 8 hours | 2 hours |
| **Agents** · The Agents view and the default landing page. | Open on · The view you land on at /. | Select: Overview, Agents, Pipeline, Health, Cost, Timeline, Releases, Media (Health and Cost only with the history store) | Overview |
| | Default filter | ToggleGroup: All / Active / Quiet / Stopped | All |
| | Default sort | Select: the Agents view's sort options | Needs attention |
| | Pinned and hidden · Pinned agents sit at the top. Hidden agents leave the Agents view, but they still count in Needs you. | a filter `Input` (`search` icon), then one row per agent: `Avatar`, name, muted role, and two ghost icon toggle buttons, Pin (`pin`) and Hide (`eye` / `eye-off`). A pressed toggle gets the `accent` background. A hidden agent's row is dimmed to 60%. | none pinned, none hidden |
| **Notifications** · Uses your browser only. No push service. | Desktop notification · When Needs you goes up. Your browser asks for permission the first time. | Switch | Off. Turning it on asks for permission. If the browser denies it, the switch goes back off with a muted "Blocked in your browser settings" hint. |
| | Count in tab title | Switch, with a mono preview chip "(3) Hive" | On |
| **About** | Version, Last publish | read-only rows: the app version and short commit in mono, and the feed's last publish time | — |
| | Reset all settings · Clears every preference on this page in this browser. | outline destructive `Button` "Reset…" with `rotate-ccw`, which opens an `AlertDialog` to confirm | — |

What changed from the request in #58, as approved:

- **Dropped: accent colour.** Honey is for the logo only (see Brand), and amber already means paused or waiting on you.
- **Dropped: "Sidebar collapsed by default".** The sidebar already remembers its last state.
- **Merged: pin and hide** into one "Pinned and hidden" list with two toggles per agent.
- **Merged: default landing view** into "Open on" under Agents, so there is no Navigation section.
- **Dropped: the theme toggle** (Obsidian redesign, 2026-11-19). The app is dark only, so the Theme row left Appearance. Density and Motion stay.
- **About** shows no infrastructure: no feed URL, hostnames or bucket names.

## Setup wizard (#73)

> **Status:** approved by rtorcato on 2026-10-23.

`/setup` replaces the env-file dance on first run. It walks the owner through the relay settings, then the optional sources, and saves them to the config store. It is served only while the dashboard has no relay settings. When the env file sets `BUZZ_RELAY_URL`, `BUZZ_PRIVATE_KEY`, `BUZZ_AUTH_TAG` and `BUZZ_OWNER_PUBKEY`, `/setup` is never served, and after Finish it redirects to `/` for good. **Env always beats saved config**, value by value.

- **No shell.** `/setup` has no sidebar, no Needs you and no header chips. It has a 56px top bar instead: the 32px Hive mark tile, "Hive" (semibold) and "Setup" (muted). Once unlocked, the right side shows a success `Badge` "`shield-check` Unlocked" and, on desktop, "setup token expires in 54 min" (muted, `text-xs`).

### The gate

A single `Card`, `max-w-[480px]`, centred 72px below the bar (24px on phones).

- Title "Set up this dashboard", then "It isn’t connected to a relay yet. To prove you run it, paste the one-time setup token from the container logs."
- **Where to find the token** (#213, approved by rtorcato on 2026-12-01; [mockups](https://media.torcato.dev/buzz-dashboard/setup-213/setup-213.html), add `?state=docker|term|installer`). A full-width two-segment `Tabs` list: "`box` Docker Desktop" | "`square-terminal` Terminal". **Docker Desktop is the default**, because someone who lands here without a token is usually the person with no terminal. The page remembers the last tab used (`localStorage`).
  - **Docker Desktop tab:** an `ol` of four steps, each with a 22px round number on the chip tint: (1) "Open Docker Desktop and choose **Containers** on the left." (2) "Open **buzz-dashboard**, then click **dashboard**." (3) "Go to the **Logs** tab." (4) "Search the logs for" a mono `setup token` chip with an outline "`copy` Copy" `Button` (`size="sm"`), so it can be pasted into the Logs search. The bold UI names are chip-tinted pills. Muted below: "Copy the code after `setup token:` and paste it below."
  - Under the steps, a **drawn illustration, not a screenshot**: a small outline of a Docker Desktop window (title bar, a sidebar with Containers highlighted, a `buzz-dashboard › dashboard` breadcrumb, a Logs tab, a search box reading `setup token`, three mono log lines with the token line highlighted). Numbered `primary` markers 1–4 sit on the matching parts. No Docker logo or artwork. It's plain HTML/CSS (or inline SVG) in theme tokens, `aria-hidden="true"`, since the steps carry the meaning. Hide it below 360px wide.
  - **Terminal tab:** "`square-terminal` Run this in a terminal", then a mono command block on `muted`, `docker logs buzz-dashboard-dashboard-1 2>&1 | grep "setup token"` (works from any folder; `compose.yaml` pins the project name so the container name is fixed), with an outline "`copy` Copy" beside it. Hint: "The line looks like `setup token: 7Q2M-…-PB3W` (valid 60 min)". A second muted hint below it: "Running `pnpm dev`? It’s printed in that terminal. Restarting the server issues a new token."
- **Link from the installer (#212).** `scripts/install.sh` opens `/setup?token=…`. The page removes `token` from the address bar on load (`history.replaceState`) and fills the field. It unlocks straight away only when the browser sends `Sec-Fetch-Site: none` (opened directly); from any other site the field is filled but the user presses Unlock, so a stranger's link can't burn the five tries. `/setup` sends `Referrer-Policy: no-referrer` and `Cache-Control: no-store`.
- "Setup token" `Input`, mono, placeholder `XXXX-XXXX-XXXX-XXXX`, focused on load.
- A full-width primary "`lock` Unlock setup" `Button` (`size="lg"`).
- A muted `text-xs` line with a top border: "`download` Used the installer? It opens this page with the token already filled in. If it didn’t, use one of the tabs above."
- **Opened by the installer** (#212, `?token=` already stripped from the address bar; shown when it didn't unlock straight away): the description becomes "…To prove you run it, unlock it with the one-time setup token." The tabs are replaced by a 10% `success` note, "`check` The installer found your setup token. Click Unlock to continue." The `Input` is filled, with a `success` border and a `success` `text-xs` "`check` Filled in by the installer" under it. The tabs move into a `Collapsible` below Unlock, "Need to find the token yourself?" (closed). The installer line is not shown.
- Muted `text-xs` footer: "The token works once and runs out after 60 minutes. Restart the container for a new one. Setting the relay variables in env skips this page entirely." plus a "Configuration docs" link.
- **Wrong token:** the input gets the destructive border and a destructive hint, "`circle-x` That token doesn’t match. Check the logs for a newer one. 4 tries left." After 5 wrong tries the token is dead, and the hint says to restart the container.
- **Token rules:** the server prints a new token to the logs at each start while setup is open. It is valid for 60 minutes and 5 tries, and unlocking uses it up. Unlocking starts a setup session that ends when those 60 minutes run out or setup finishes. The token never appears in the page, except in the field when the installer filled it in.
- **Phones:** the same card at full width. The tabs stay side by side, the command block truncates with an ellipsis (Copy still copies the whole line), and the illustration shrinks to fit.

### The steps

A `max-w-[1040px]` page: a 240px stepper column, then the step `Card`, with a 40px gap.

- **Stepper** (`nav`, `aria-label="Setup steps"`, sticky): one row per step with a 28px round marker, the step name (500) and a muted `text-xs` line. The current step is on `muted` with a `primary` marker and `aria-current="step"`. Done steps show `check` on a 14% `success` tint, and later steps a numbered outline marker in muted text. Under the steps, a dashed note: "`lock` Setup closes for good when you finish, and the token in the logs stops working."
  1. Dashboard key · Its own read-only identity
  2. Owner · Vouch for it in Buzz, once
  3. Relay · Test the connection
  4. Optional sources · GitHub, media, history
  5. Finish · Review and close setup
- **Step card:** a muted "Step 2 of 5" kicker, the title (`text-xl font-semibold`), a muted description, the body, then a footer with a top border: ghost "`arrow-left` Back" on the left (none on step 1) and the primary "Continue `chevron-right`" on the right, both `h-10`. **Continue is disabled until the step passes** (`aria-disabled`, 50% opacity).
- **Phones:** the stepper is replaced by "Step 2 of 5 · Owner" (500) with "Next: Relay" muted on the right, over a 5-segment progress bar (4px, `foreground` for done and current, `border` for the rest). Footer buttons stack full width at 44px, Continue on top.

**1. Dashboard key.** "Give the dashboard its own key" · "The dashboard joins your relay as its own Nostr identity, never yours or an agent’s. We made one for it on this server."

- A bordered box: the 44px mark tile, "Hive dashboard" (500) and its npub (mono, muted, truncated), and an outline "`copy` Copy npub". Under it, muted `text-xs`: "`server` Generated just now. The private key stays on the server, in a file only the server can read. It is never sent to this browser."
- "What this key can do", three columns (stacked on phones): `circle-check` (success) "Answer the relay’s login challenge, so it can read your channels", then `circle-slash` (muted) "Post to a channel, DM anyone or act on GitHub" and "Hold your owner key. That stays in your extension."
- A `Collapsible`, "Already have a key for this dashboard?": "Set `BUZZ_PRIVATE_KEY` in the env file and restart. Setup then shows it here as “Set in env” and skips this step."
- The server generates the keypair on its first visit to this step, and only the npub goes to the browser. The private key is not encrypted at rest: it is the root key that #68 derives its wrapping key from, so it cannot be wrapped by itself. It is written to the config volume as a `0600` file owned by the server user, and that file permission is its only protection, the same as `BUZZ_PRIVATE_KEY` in an env file. The copy above must not say "encrypted".

**2. Owner.** "Let your Buzz account vouch for the dashboard" · "Your relay only lets the dashboard in if a member vouches for it. You do that once in Buzz desktop, then paste the proof it gives you here. Your own key never leaves Buzz." No NIP-OA wording and no JSON on screen. The body is one card with three numbered parts, each a 28px round marker (outline, muted number) with a 500 title and a muted line. A part's marker turns to `check` on the 14% `success` tint once it's done.

- **1. Copy the dashboard's key.** "This is the key Buzz will vouch for. It's public, so it's safe to copy and share." A bordered box: the 32px mark tile, "Hive dashboard · public key" (muted), then the key in hex (mono, wraps, never truncated) with its first and last four characters in 600 `foreground` and the rest muted. An outline "`copy` Copy key" on the right (under the key on phones) turns into "`check` Copied" for 2 seconds.
- **2. Authorize it in Buzz desktop.** Five short lines, marked a to e on screen, with every button name Buzz shows as a mono chip (`muted` background, 1px `border`, rounded):
  1. "Open Settings › Buzz › Security."
  2. "Select Authorize external identity and paste the key."
  3. "Select Authorize identity. Check the key Buzz shows starts with `3f9a` and ends with `c21e`." The two groups are the real first and last four characters of this dashboard's key.
  4. "Select Authorize this key."
  5. "Select Copy ownership proof. Buzz puts the proof on your clipboard."
- **3. Paste the proof here.** An "Ownership proof" `Textarea` (mono once filled, 4 rows), placeholder "Paste the proof Buzz copied". It checks on paste, with no button press. Under it an outline "`shield-check` Check proof", disabled while the field is empty, with muted "We check it as soon as you paste." beside it. The button stays for typed or edited input.
- **Safety line,** muted `text-xs` under the card body: "Only paste a proof for this key. It doesn't expire." plus a "Step-by-step guide" link (`external-link`) to the relay-identity doc's Owner attestation section, not the configuration page.
- **Proof checked:** the field gets the success border and all three markers show `check`. A box on the 6% `success` tint with a 35% border: a 40px `Avatar`, a success `Badge` "`circle-check-big` Proof checked", and the owner's npub (mono, muted). It shows a name only if the server already has one; the relay comes in step 3, so most of the time it's the npub alone. Under it, muted: "`key-round` **This account becomes the dashboard's owner.** Only it can sign in to snooze, ack and change sources." Continue unlocks.
- **Errors** sit under the field in a `role="alert"` line, `circle-x`, destructive text with a bold first sentence, and the field gets the destructive border. Continue stays disabled.
  - **Proof for another key:** "**This proof isn't for this dashboard's key.** Buzz may have authorized a different key. In Buzz, authorize the key above, ending in `c21e`, and copy a new proof." The server can't tell which key a wrong proof was made for, so the message never names one.
  - **Not a proof** (a pasted npub, hex key or other text): "**That isn't an ownership proof.** It looks like a public key. In Buzz, finish step 2 and select Copy ownership proof, then paste what it copies." Say "It looks like a public key" only when it does; otherwise leave that sentence out.
  - **Anything else the server rejects** (bad signature, unreadable): "**Buzz didn't make this proof for this dashboard.** Copy a new proof from Buzz and paste it again."
- **Phones:** the three parts stack at full width, the key wraps, and Copy key and Check proof are full width at 44px.
- **Out of scope:** signing from a browser extension. #156 tracks it.
- A checked proof sets the owner (`BUZZ_OWNER_PUBKEY`) and the auth tag (`BUZZ_AUTH_TAG`). Pasting a proof doesn't sign anyone in, so the owner signs in after Finish.

**3. Relay.** "Connect to your relay" · "Where your Buzz community lives. The dashboard logs in with its key and your attestation, then counts your agents."

- "Relay URL" `Input` (mono, `wss://` placeholder) with an outline "`plug-zap` Test again". The test runs by itself when the step opens.
- A hint under the input (`text-xs`, muted, linked to the field with `aria-describedby`): "It's the address you open Buzz at, with `wss://` in front. If your community is at `https://acme.communities.buzz.xyz`, enter `wss://acme.communities.buzz.xyz`." Followed by a "How to find it" link to the docs section "Where to find your relay URL".
- Pasting the web address works too. On Test, an `https://` address or a bare host becomes `wss://host` (path, query and fragment dropped) and the field shows the result; `ws://` stays for local relays. The server normalises the same way before it saves.
- A checklist, `aria-live="polite"`, one row each with a status icon, the text and a muted right-hand detail:
  - "Reached the relay" · "84 ms".
  - "Logged in as `npub1…`, vouched for by Sam" · "NIP-42".
  - "**Found 14 agents** in 9 channels", with a 28px overlapping `Avatar` stack of the first five and "Fern, Gale, Juniper, Briar and 10 more" (muted, `text-xs`).
- **A check fails:** it gets `circle-x` and a bold destructive title in plain words, "The relay refused the login", then muted "The account that signed the attestation isn’t a member of this community. Sign with a member account, or add the dashboard’s key as a member in Buzz.", then the relay's own reply in mono `text-xs` ("relay said: restricted: not a member"), then an outline "`arrow-left` Back to Owner" when the fix is there. Checks after it show `circle-dashed`, muted, with "skipped". A failed "Reached the relay" says so and asks for the URL instead.

**4. Optional sources.** "Optional sources" · "Each one turns on more of the dashboard. Skip any of them: you can add them later in Settings → Sources." Continue is always on here.

- One bordered row per source: a 36px icon tile on `muted`, the name (500) with a status `Badge`, and a muted line saying what it turns on. On the right, an outline "Set up" that expands the row, or a `chevron-down` once it's open.
  - **GitHub** (`git-branch`) · "Pipeline, Releases, red CI and blocked issues in Needs you".
  - **Media bucket** (`images`) · "The Media view, from an R2 bucket (read-only key)".
  - **History database** (`database`) · "Postgres: Health, Cost, Timeline search, alerts and snooze".
- Badges: muted "Skipped" until tested, success "`circle-check-big` Tested" once the test passes. A failed test shows the plain-words reason under the Test button in destructive text, and the source stays Skipped.
- **GitHub, expanded:**
  - "Token": a password `Input` showing `github_pat_••••…Q7wd` with an `eye` toggle, and the hint "Fine-grained and read-only: Metadata, Issues, Pull requests, Actions and Deployments." plus a "Create one" link (`external-link`).
  - "Read repos owned by" (`GITHUB_OWNERS`): a tag field, one removable `Badge` per user or org (`x` button, `aria-label="Remove example-org"`), then an inline input "Add a user or org…". Enter or a comma adds one.
  - "Accounts that name agents in PRs" with a muted "optional" (`GITHUB_TRUSTED_AUTHORS`): the same tag field, hint "PRs from anyone else show as Unattributed."
  - An outline "`plug-zap` Test", then the result: "`circle-check-big` Token for `example-org` · 12 repos · 4,998 of 5,000 calls left".
- **Media bucket** and **History database** expand the same way, with their own fields (`MEDIA_BASE_URL` and the four `R2_*` values; `DATABASE_URL`) and a Test. Every secret field is a password input showing only its last 4 characters.

**5. Finish.** "Review and finish" · "Check everything once more. Finishing saves it and closes setup."

- A summary list, one row per item: a status icon (`circle-check-big` success, or `circle-dashed` muted for skipped), the label (muted, 140px), the value, and an "Edit" link that jumps back to that step. Values: the dashboard npub, the owner's name and npub, the relay URL with "· 14 agents", the GitHub owners with "· 12 repos", and "Skipped" or "Skipped · live view only" for the rest. Secrets show as their source, never their value. Rows stack on phones, with Edit on the right.
- A `muted` box: "`lock` **Finishing closes /setup for good.** The setup token stops working. Sign in as Sam to change sources in Settings, or set values in the env file, which always wins."
- The primary button reads "Finish setup `chevron-right`".

**Done.** The same centred 480px card as the gate: a 56px success circle with `check`, "The dashboard is ready", then muted "Connected to `relay.example.com` with 14 agents. You’re signed in as Sam, and /setup is now closed.", a primary "Open the dashboard `arrow-right`" (`size="lg"`) and a muted hint, "Next, if you want cost: Settings → Sources → Cost source."

- **Rules:** setup writes only the dashboard's own config. It never posts to the relay or GitHub. The attestation is signed in the extension and sent to the dashboard's server only. A value set in env shows as "Set in env", read-only, and its step or field is skipped.
- **Motion:** the spinner turns only while waiting on the extension or a test, and stays static under `prefers-reduced-motion`. Steps swap without animation.

## Components

Use stock shadcn/ui only, with no custom components: `Card`, `Badge`, `Table`, `ToggleGroup`, `Select`, `Avatar`, `Alert`, `Button`, `Dialog`, `Tooltip` and `ScrollArea`. Use shadcn charts (`ChartContainer` + Recharts `BarChart`) for every chart. One exception: the Agents card's 7-day sparkline is a small inline SVG, because it has no axes, tooltip or legend to justify adding Recharts. Switch it to a `BarChart` once another view adds Recharts. Icons come from `lucide-react`. The agent page adds `Breadcrumb` and `Skeleton`. The sidebar and Settings (#58) add `Sidebar`, `Sheet`, `Separator`, `Switch`, `Input` and `AlertDialog`. The history views (#39 to #47) add `Tabs`, `DropdownMenu`, `RadioGroup` and `Checkbox` (the signer dialog); their charts are stacked `BarChart`s (vertical for Health and Cost, `layout="vertical"` for the Flow step bars). The thin per-row bars in the Flow PR table and the Cost top-agents table are plain flex `div`s, like the sparkline, since they have no axes or tooltip. The setup wizard (#73) adds `Collapsible` and `Textarea`. Editing agents adds `Sonner` for the save toast. Two new packages: `qrcode` for the sign-in QR code (rendered as SVG) and `react-markdown` for the Memory card (raw HTML off). Config history reuses `Sheet`. The tag fields (Add a hive's admin and viewer lists) are `Badge`s inside an `Input`-styled box, and the setup wizard's phone progress bar is plain `div`s. The one non-shadcn component is [motion-primitives](https://motion-primitives.com) `AnimatedNumber`, which brings in the `motion` package (approved by rtorcato on 2026-10-16). Two [Magic UI](https://magicui.design) components, `AnimatedShinyText` and `BlurFade`, are copied in through the shadcn registry and use the same `motion` package, so they add no new dependency. See Motion.

## Motion

Motion explains a change. It never decorates. It runs only when a value changes, never on a plain refresh where nothing changed. It animates `transform` and `opacity`, plus colour for tints. Every item turns off under `prefers-reduced-motion: reduce`, so values swap at once.

| What moves | How | Timing | Source |
|---|---|---|---|
| Cost chip amount and "Running N / 14" | `AnimatedNumber`, `springOptions: { bounce: 0, duration: 600 }` | ~600ms | motion-primitives. Use no bounce, so a % never wobbles across a threshold. |
| Cost chip and status badge change state | `transition-colors`, plus a fade and scale from 95% on the new badge | 200ms ease-out | tw-animate-css (`animate-in fade-in zoom-in-95`) |
| Needs-you row appears / leaves | fade and 4px slide from the top / fade out | 200ms in, 150ms out | transitions.dev list item (`animate-in fade-in slide-in-from-top-1`) |
| Stalled ring appears on a card | `transition-shadow` | 300ms, once | — |
| Cards re-sort (e.g. a stalled agent moves first) | `motion` `layout` on each card | 300ms, `cubic-bezier(0.16, 1, 0.3, 1)` | motion; easing from kinetics.colorion.co |
| Snooze menu opens / closes | fade and zoom from 95% | 150ms in, 100ms out | shadcn `DropdownMenu` default |
| History expands in Needs you, rule editor opens | height via `grid-template-rows: 0fr → 1fr`, plus fade | 200ms ease-out | transitions.dev accordion |
| Card hover | `translateY(-2px)` and a darker border | 150ms | transitions.dev card lift |
| Running dot | one `ping` when an agent goes to Running, then a steady dot | 1 × 1s | Tailwind `animate-ping`, run once. Never loop it: 12 pulsing dots is noise. |
| Agents card → agent page | native View Transitions: `view-transition-name` on the avatar and the name, so they morph into the hero | 250ms, same easing | Next.js `viewTransition` (experimental flag), no extra package |
| Agent settings and Edit profile modals open / close, copy confirm | fade and scale from 96%, overlay fades; copy icon swaps to `check` (scale 0.8→1) for 1.5s | 200ms in, 150ms out, `cubic-bezier(0.23, 1, 0.32, 1)`; icon 150ms | shadcn `Dialog`. Reduced motion: opacity only. |

No Lottie on these screens. A looping illustration pulls the eye on a screen you only glance at. Keep it for a future "All clear" state.

### Memory, cost sign-in, config history, hive icons and presence

Approved by rtorcato on 2026-11-11. Layouts are as specced above; this adds motion only. Every duration is 300ms or less, and only `transform`, `opacity` and `filter` move (plus `width` on the sliding pill, `grid-template-rows` for accordions and colour for tints). Live counters update in place, with no per-tick animation.

**Curves** (CSS custom properties, set once in `globals.css`):

| Token | Value | Use |
|---|---|---|
| `--ease-out` | `cubic-bezier(.23, 1, .32, 1)` | Default for enters, swaps, fills and menus |
| `--ease-drawer` | `cubic-bezier(.32, .72, 0, 1)` | Sheet opening (iOS drawer curve) |
| `--ease-tab` | `cubic-bezier(.22, 1, .36, 1)` | Sliding tab and selection pills |

**Shared effects** (one implementation each, reused across the screens):

| Effect | How | Timing | Source |
|---|---|---|---|
| Sliding pill (tabs, selected row) | an absolutely positioned pill moves with `transform` + `width`; the label colour fades | 250ms `--ease-tab` (220ms for the memory row highlight) | transitions.dev 16 tabs sliding |
| Soft text swap (a changed number or label) | old value out, new value in: opacity, `blur(2px)` and a 4px `translateY` | 160ms `--ease-out` | transitions.dev 34 text swap soft |
| Icon swap (spinner → check, copy → check) | both icons stacked in one grid cell; cross-fade with scale 0.6 → 1 and `blur(2px)` | 180ms `--ease-out` | transitions.dev 09 icon swap |
| Success check | pops from scale 0.7 and −25°, then the stroke draws (`stroke-dashoffset`) | 300ms pop, 210ms draw after a 90ms delay (300ms in all) | transitions.dev 10 success check |
| Shimmer (work in progress) | gradient clipped to the text, sweeping left to right, only while the work runs | 1.8s linear loop, stops when the work ends | Magic UI `AnimatedShinyText` |
| Enter (cards, rows) | fade, 8px rise and `blur(4px)` → 0 | 260ms `--ease-out` | Magic UI `BlurFade` |
| Leave | fade and scale to 0.98 | 140ms `--ease-out` | — |
| Fold open / closed | `grid-template-rows: 0fr ↔ 1fr` plus fade | 260ms rows, 200ms opacity | transitions.dev 21 accordion |

**Per screen:**

| Screen | What moves | Timing |
|---|---|---|
| Cost: reading turn reports | "Reading new turn reports" shimmers; the count soft-swaps as it climbs and the progress bar fills with `scaleX`. On finish the spinner icon-swaps to a success check, and the strip folds closed 1.4s later. | as shared effects |
| Cost: 7d / 30d / 90d | Sliding pill. Each changed figure soft-swaps. Chart bars regrow from the baseline with `scaleY`, left to right. | bars 300ms `--ease-out`, 30ms stagger |
| Memory: pick a record | Selection highlight slides to the row; the reader cross-fades to the new record. | 220ms highlight, 160ms cross-fade |
| Memory: Copy | Icon swap to a check and text swap to "Copied"; both revert after 1.6s. | 180ms |
| Memory: core meter | Fills once with `scaleX` on first view of the card, never on refresh. | 300ms `--ease-out` |
| Config history: sheet | shadcn `Sheet` opens with `translateX` and closes faster along the same path; the overlay fades. Revisions enter with a stagger. | open 300ms `--ease-drawer`, close 200ms `--ease-out`; rows 260ms, 80ms + 35ms × index |
| Config history: Revert to this | Opens Review and save. On Save, "Publishing…" shimmers on the button, then a success check. The new revision enters at the top of the list, the Live tag slides to it, and a Sonner toast rises. | as shared effects; Sonner default |
| Hive switcher: menu | `DropdownMenu` grows from the trigger (`transform-origin` at the trigger) with fade and scale 0.96 → 1. Items tint on hover. | 180ms in, 120ms out; hover 120ms |
| Hive switcher: icons | Each tile shows initials until its relay's icon loads, then the icon fades in from `blur(4px)`. Only on first load: an icon already in the browser cache shows at once with no fade. | 260ms `--ease-out` |
| Hive switcher: ⌘1 to ⌘9 | **No animation.** Keyboard shortcuts are used dozens of times a day, so they switch instantly. | — |
| Agents: presence loading | Badges read Unknown with a shimmering "Reading presence…" line. As each read lands, its badge soft-swaps to Active or Quiet. A failed read stays Unknown. | 160ms per badge |
| Agents: All ↔ Archived | Current cards leave together; the archived banner folds open; the archived cards enter with a stagger. Switching back to All does not replay the presence load. | leave 140ms, fold 260ms, cards 260ms with 40ms stagger |

**Reduced motion** (`prefers-reduced-motion: reduce`, or Settings → Motion → Reduced): nothing slides, scales, grows or staggers. Pills, the sheet, menus, bars and fills jump to their end state. Shimmer becomes static muted text, the spinner stays still, and the check appears fully drawn. Plain opacity cross-fades stay, because they carry the "this changed" signal without movement.

**Not used:** Aceternity and rareui, which are built for marketing pages. No Lottie.

## Rules

- **Status = color + icon + label**, never color alone. Status colors are never used as chart series, with one exception: the Health turns chart, where the error series *is* the status (its legend carries the icon too).
- **Estimates are labelled.** Every dollar figure says "est." or sits under the "Estimated, at API list price" pill.
- **Unconnected sources show nothing,** never a zero or a placeholder figure (see History views).
- **Numbers** use `tabular-nums`. Repo names, SHAs and labels use JetBrains Mono at 13px.
- **Charts** have 4px rounded bar tops, a dashed recessive grid, a tooltip on hover, and a legend when there are two or more series.
- **Touch targets** are at least 36px on desktop, and rows are at least 44px on phones. Keep shadcn's default visible focus ring (`ring`).
- **Breakpoints:** below 640px, one column; `md`, 2 columns; `xl`, 3 columns or cards side by side. On phones the chart shows 7 days.
- **Freshness:** after 5 minutes without a successful refresh, the Live chip's "synced 7m ago" turns `warning`. A failed source shows a destructive `Alert` on its own sections only. The other sections keep rendering.
- **Contrast:** meet WCAG 2.1 AA in the dark theme, the only one. The status tokens below are text-safe (at least 4.5:1) on `background` and on their own 10% tint.

## Data display notes

- **Build the agent roster from pubkeys, deduplicated.** The relay holds several profiles under the same name, and older names (for example Fizz and Comb) belong to agents that have since been renamed. Show one card per live agent, not one per profile.
- **Show repo names exactly as GitHub returns them.** Don't change their case.

## Docs site

The docs site (`apps/docs`, Docusaurus v3, themed by shared-docs) leads with the real dashboard, so a visitor sees what they get before reading a word. The home page answers "what does it look like?" with screenshots, not text cards.

It stays inside Docusaurus: only `src/pages/index.tsx` and `index.module.css` change, plus a token override in `src/css/custom.css`. Docs pages, navbar, sidebar, Siblings and the shared footer are untouched. Use Infima buttons (`button button--primary button--lg`, `button--secondary`), the shared `--jt-*` tokens and the honey `--ifm-color-primary` the site already ships. Honey is fine here: the "amber means waiting" rule is for the app, not its marketing page.

### Home page, top to bottom

1. **Hero** (centred, max 1120px).
   - Eyebrow pill in Geist Mono 13px with a green dot: "Read-only · self-hosted · one Docker image".
   - `h1` (clamp 2.5rem to 4rem, weight 800, tracking -0.035em): "Does anything need you *right now?*", with "right now?" in the accent colour (a `<span>`, not `<em>`, so it isn't read as emphasis).
   - Lede (1.25rem, `--jt-muted`, max 40rem): "A dashboard for your Buzz hive. See what every agent is doing and which pull requests are waiting on you, without scrolling a single channel."
   - CTAs: primary "Get started →" to `/docs/quick-start`, secondary "View on GitHub" to the repo.
   - A browser frame below the CTAs: 38px bar with three dots and a fake URL `hive.your-network.internal/agents` in mono, then the Agents screenshot. 1px `--jt-border` border, 14px top radius, no bottom border, a soft drop shadow, and a 120px fade into the page background at the bottom. A faint accent radial glow (14% light, 18% dark) sits behind the hero.
2. **"What you get today"**: kicker, `h2` "One page instead of every channel.", sub "Built for people running several agents that open issues and PRs. These are real views, shown with sample data." Then four feature rows, alternating image side (5fr copy / 7fr image, 56px gap, 72px between rows). Each row has a mono uppercase kicker in the accent, an `h3`, one paragraph and 2–3 ticks (an 18px accent-tinted check tile). Images sit in a 14px-radius bordered card with the same shadow.
   - **Needs you** (image right): "The answer opens Overview." Ticks: pull requests labelled merge-ready; a hive paused for usage, with a countdown to the reset; usage meters for the 5-hour and 7-day windows. Image: the Needs-you card crop.
   - **Agents** (image left): "Every agent at a glance." Ticks: running or stopped, uptime and last turn; what it is working on, from its latest message; home channel, messages today and a 7-day sparkline. Image: the agent grid crop.
   - **Agent page** (image right): "Drill into one agent." No ticks. "Runtime, model and activity over 7, 14 or 30 days. Claims and recent PRs join this page with the GitHub reader."
   - **Media** (image left): "Mockups and screenshots, by repo and day." No ticks. "Point it at your R2 bucket and every upload shows up within a minute, grouped by repo and date, with a copy-link button on each file."
3. **Phone band** (`--jt-bg2` background, 1px borders top and bottom): copy left ("On your phone" / "Check the hive from anywhere on your network" / "The same views fit a phone. Put it behind Tailscale or Cloudflare Access and glance at it between meetings."), two phone frames right (250 × 470, 40px radius, 10px ink bezel), dark first, light second offset 48px down.
4. **Principles** ("Small on purpose"): the three existing pillars, unchanged copy except the third ("No login, so it stays on your network."), each with a 36px accent-tinted icon tile: lucide `eye`, `bell`, `box`.
5. **Quick start** ("Running in two minutes", "Three relay settings in an env file, then one command."): copy and a primary "Read the quick start →" left, a code block right with the `.env` (`BUZZ_RELAY_URL`, `BUZZ_PRIVATE_KEY`, `BUZZ_OWNER_PUBKEY`) and the `docker run … -p 127.0.0.1:3000:3000 ghcr.io/rtorcato/buzz-dashboard:<tag>` line. Use Docusaurus `CodeBlock` (`@theme/CodeBlock`, `language="bash"`) so it gets the copy button and theme colours. Keep it in step with `docs/quick-start.md`.
6. **Next views** ("On the way"): three cards, Pipeline, Releases and Timeline, each with a dashed mono "Planned" pill and one line. Drop a card once its view ships and add a feature row for it.
7. **Siblings** and the **footer**: unchanged.

**Responsive:** below 996px (Infima's `--ifm` mobile breakpoint) the feature rows stack, image after copy whatever the desktop side, and the phone band stacks with the phones centred. Below 640px show one phone only (dark), and drop the browser-frame bar so the screenshot gets the width.

### Screenshots

- Real views running on sample data only. No real names, pubkeys, channels, repos or bucket keys. Sample repos are `example-app` style names.
- One light and one dark file per shot, in `apps/docs/static/img/screens/`: `agents`, `needs-you`, `agents-grid`, `agent-page`, `media` (desktop, 1440 × 900 viewport at 2x) and `mobile` (390 × 844 at 3x). `needs-you` and `agents-grid` are element captures of those regions of the Agents view, not CSS background crops, so they scale and carry their own alt text.
- Each pair renders through `@theme/ThemedImage` so the theme toggle swaps it. Once the capture script reruns on the dark-only app it shoots one dark file per shot, and both `ThemedImage` sources point at it. Wrap every `ThemedImage` in a `div` that carries the module class: ThemedImage sets `display: initial`, which beats a class put on it directly.
- Ship WebP (quality 82). Give every `img` `width` and `height` to avoid layout shift, `loading="lazy"` below the hero and `fetchpriority="high"` on the hero.
- A capture script regenerates the whole set when the UI changes, so nobody hand-crops. It starts the app in a sample-data mode, freezes the clock, and walks each view in both themes.

**Alt text** (keep it this specific):

| Shot | Alt |
|---|---|
| `agents` | The buzz-dashboard Agents view: a Needs-you card with three PRs ready to merge, four stat tiles, and a grid of agent cards with status, runtime and a 7-day sparkline. |
| `needs-you` | The Needs-you card listing PRs ready to merge and a usage pause with its reset countdown. |
| `agents-grid` | Agent cards, each with an avatar, status badge, runtime row, latest message and a 7-day sparkline. |
| `agent-page` | An agent page: avatar, Active badge, runtime strip, stat tiles and a Runtime panel. |
| `media` | The Media view: thumbnails grouped under example-app by date. |
| `mobile` | The Agents view on a phone. The first (dark) phone carries this alt; the second (light) phone is the same view, so it gets `alt=""`. |

### Accessibility

- Raise `--jt-faint` for this site in `custom.css`: `#5f6b7a` light (5.4:1 on white, 5.1:1 on `--jt-bg2`) and `#768397` dark (5.0:1 on `--jt-bg`, 4.6:1 on `--jt-surface`). These match the shared-docs fix (rtorcato/shared-docs#170), so delete the override once this site picks up that release. The shared values (`#8a95a5` 3.0:1 on white, `#647184` 3.9:1 on `#0a0e16`) fail AA for small text.
- Body text, muted text and the accent all pass AA in both themes: `--jt-muted` 5.8:1 light and 7.4:1 dark; honey `#a35d00` 5.1:1 on white; `#e19b34` on `#0a0e16` 8.2:1. The primary button's ink label on honey is 8.2:1 too.
- The fake browser bar, the glow, the check tiles and the icon tiles are decorative (`aria-hidden`). Headings stay in order: one `h1`, `h2` per band, `h3` per feature row.
- No motion. Nothing on this page needs it.

## Brand

The brand assets in [`brand/`](brand/) come from [`@rtorcato/brand-kit`](https://github.com/rtorcato/brand-kit): a dark README banner (desktop and mobile), a social card, and a favicon (`favicon.svg`, `favicon-512.png`, `favicon.ico`). Buzz is a bee, so the brand is honey and honeycomb.

- **Mark:** the pulse cell (rtorcato's pick, 2026-10-21). A solid ink (`#0A0E16`) hive cell, a pointy-top hexagon with round corners, with a honey heartbeat line (2.2px, round caps) cut through it, on a rounded honey tile (`rx 8` on 32). It reads as "watching the hive" and stays sharp at 16px, where the earlier outlined honeycomb went muddy. The source is `brand/favicon.svg`; the banners and social card pull it in with `<image>`, so editing that one file updates every canvas. In the app, render the tile from the same SVG (import `src/app/icon.svg` or copy its two paths), never redraw it.
- **Accent:** amber honey `#e19b34` on dark (8.2:1 for ink on the tile, 8.1:1 on `#0d1117`). On light surfaces use `#a35d00` (5.1:1 on white). Honey sits between js-common gold and cf-common orange, so the mark and the honeycomb are what tell this repo apart.
- **Honeycomb field:** the banner, mobile banner and social card carry a faint honeycomb (accent strokes at 22%, a few cells filled with honey at 28%), faded away from the text. It is hand-added on top of brand-kit's output, so `brand-kit doctor` reports those three SVGs as differing from the brand meta. After a `brand-kit --update`, re-add the honeycomb `<g>` from git history and run `npx @rtorcato/brand-kit render`.
- **No light banners:** the honey accent is under 3:1 on white, so the README ships the dark banners only, like the other torcato.dev repos.
- **In the app:** honey appears on the logo tile only. Inside the app amber already means "paused" or "waiting on you", so the UI stays neutral and never uses the honey accent for anything else.
- **App icon:** copy `brand/favicon.ico` to `src/app/favicon.ico`, and `brand/favicon.svg` to `src/app/icon.svg`.
- **Regenerate:** `npx @rtorcato/brand-kit --update --accent '#e19b34'` after changing the tagline or accent, then re-add the honeycomb and run `npx @rtorcato/brand-kit doctor`. Don't hand-edit the PNGs.

## Tokens

The Obsidian redesign (see its Tokens) replaces the `.dark` base colours and adds `--series-*`, `--faint`, `--chip`, `--grid` and `--destructive-foreground`. The `:root` values below are no longer used, since the app is dark only. The theme is shadcn's `neutral` base, unchanged. On top of it there are three status tokens (`--success`, `--warning`, `--info`) and re-stepped `--chart-1..3`. shadcn's default chart colors change hue between themes, so these keep "opened" blue and "merged" orange in both themes, and the pair passes a colorblind check. The honey brand accent stays out of the UI, because amber means "waiting on you".

Merge these into `src/app/globals.css`. Values not listed keep the shadcn defaults.

```css
:root {
  --success: oklch(0.527 0.154 150.069);   /* green-700 */
  --warning: oklch(0.555 0.163 48.998);    /* amber-700 */
  --info: oklch(0.546 0.245 262.881);      /* blue-600 */

  --chart-1: #2a78d6;                      /* PRs opened */
  --chart-2: #eb6834;                      /* PRs merged */
  --chart-3: oklch(0.708 0 0);             /* neutral single-series activity */
}

.dark {
  --success: oklch(0.792 0.209 151.711);   /* green-400 */
  --warning: oklch(0.828 0.189 84.429);    /* amber-400 */
  --info: oklch(0.707 0.165 254.624);      /* blue-400 */

  --chart-1: #3987e5;
  --chart-2: #d95926;
  --chart-3: oklch(0.556 0 0);
}

@theme inline {
  --color-success: var(--success);
  --color-warning: var(--warning);
  --color-info: var(--info);
}
```

**History views (#39 to #47)** add three sets. Merge them the same way, with `--color-*` aliases in `@theme inline`.

```css
:root {
  --model-1: #2a78d6;   /* top price tier (opus) */
  --model-2: #1baf7a;   /* middle tier (sonnet) */
  --model-3: #6250d6;   /* low tier (haiku) */

  --stage-1: #86b6ef;  --stage-1-foreground: #0a0a0a;   /* opened → first review, 9.4:1 */
  --stage-2: #5598e7;  --stage-2-foreground: #0a0a0a;   /* review and changes, 6.6:1 */
  --stage-3: #104281;  --stage-3-foreground: #ffffff;   /* approved → merged, 9.9:1 */

  --mark: #fde68a;     --mark-foreground: #0a0a0a;      /* search match, Buzz badge, 15.9:1 */
}

.dark {
  --model-1: #3987e5;
  --model-2: #199e70;
  --model-3: #9085e9;

  --stage-1: #184f95;  --stage-1-foreground: #ffffff;   /* 8.1:1 */
  --stage-2: #256abf;  --stage-2-foreground: #ffffff;   /* 5.4:1 */
  --stage-3: #86b6ef;  --stage-3-foreground: #0a0a0a;   /* 9.4:1 */

  --mark: #5c4a00;     --mark-foreground: #fafafa;      /* 8.3:1 */
}
```

- **Model colours** pass the colorblind validator as a set in both themes. They are graphics, not text: against the background, light `--model-2` is 2.8:1, under the 3:1 for non-text contrast, so the stacked segments are split by 2px gaps and every value is also in the legend, the tooltip and the top-agents table. Don't use them for text.
- **Stage colours** run light to dark in step order in light mode and dark to light in dark mode, so the last step is always the most prominent. The in-bar hour labels use the paired `-foreground`, all AA.
- **`--mark`** is a pale highlight, not `--warning`, and always sits behind text, so it doesn't read as "waiting on you".

### Type

Use Inter for UI text (`cv11`, `ss01`) and JetBrains Mono for code-like values (keys, repos, npubs), replacing Geist and Geist Mono (Obsidian redesign). All numbers are `tabular-nums`. Page title 28px bold at −0.025em, KPI value 30px bold at −0.03em. Otherwise Tailwind's default scale: section heading `text-lg font-semibold`, card title `font-semibold leading-none`, stat value `text-3xl font-semibold tracking-tight tabular-nums`, body and descriptions `text-sm`, badges and meta `text-xs`, and code-like values `font-mono text-[13px]`.

## Ask an agent (#246)

A right-side `Sheet`, 480px wide (full screen on phones), dark only until the app-wide theme issue lands. It opens from ⌘K ("Ask an agent…") and from the **Ask** button on each Approvals row (issue, deploy gate, Version Packages PR). The row stays highlighted behind it. Owner only: viewers and signed-out visitors get no entry point.

- **Parts:** agent picker (presence dot: online, busy with a task count, offline with last seen; "Suggested for this item" lists whoever is linked to the item first), context chip (repo, number, label, title; removable), question box with starter suggestions, a "Posts to" line naming the channel (the item's repo channel, else the agent's home channel; the owner can change it), and the send button.
- **Busy:** amber banner, sending is never blocked. **Offline:** muted banner saying the message waits in Buzz, plus online agents to ask instead. The dashboard cannot yet see task counts, so no agent shows as busy until a source for that exists.
- **No Buzz session:** a dashed card, shown when the page has no Nostr sign-in, no extension, or an extension holding a different key than the owner's. The send path is then **Copy link and open Buzz**: it copies the message (a mention, the question and the item link) and opens `BUZZ_WEB_URL`. With a matching extension the card is gone and the button reads **Send to <agent>**.
- **Sending and reply:** Enter (or **Send to <agent>**) signs a kind 9 message mentioning the agent and publishes it. The panel then shows "Posted to #channel", a typing shimmer with a timer, and the agent's reply when it lands in that thread; further questions go in the same thread (a NIP-10 reply). The panel can close while waiting: the thread's root id is kept in this browser's localStorage, and reopening the item shows the thread again. A thread stays in its channel (the "Posts to" line shows it without a picker); **Start a new thread** forgets it so another question can go elsewhere. If the connection drops, the reply stream reconnects with a backoff and asks again; a send after a drop opens a fresh connection and re-attaches the stream, and the thread shows a short note while it is down. The relay is the gate: a refusal such as "only members can post in this channel" is shown as the relay said it, and the panel never joins a channel. Phones with no NIP-07 extension use the copy fallback; a NIP-46 phone signer is a separate follow-up.
- **Rule:** posts only on Enter, only as the owner, only to channels he's already in. See the Read-only rule.

### Your AI (#246, step 2)

The picker has two groups: **Buzz agents** (round avatars with presence) and **Your AI** (square tiles, named whatever the owner typed). With no Buzz agent linked to the item, the default AI comes first.

- **Private to you:** a line under the chip names what is sent (title, labels, body, last 20 comments, plus the diff only when that AI's switch is on) and where it goes ("goes to Anthropic", or "stays on this server" for Ollama). Nothing reaches Buzz unless the owner presses **Share**. With the owner's extension, Share posts the reply (and the item link) as the owner to the item's repo channel, with no mention; without it, or when the item has no repo channel, Share copies the reply and opens Buzz.
- **Streaming:** the reply streams in the panel as plain text (no HTML, no remote images). **Stop** cancels it. When the AI can't be reached the panel says "Not reachable", sends nothing elsewhere, and puts the question back in the box.
- **Settings → AI** (owner only, a fourth Settings tab): list of AIs with Working / Not reachable, **Add an AI** (provider, endpoint for Ollama and compatible, key; the key is checked and the provider's models listed), default AI, the per-AI "Can see PR diffs" switch (off by default), **Replace key**, Remove. Changing an AI's endpoint needs the key typed again. If the encrypted store isn't available the tab says so and keeps nothing.
- **Keys:** see SECURITY.md, Your AI keys. The browser only ever gets the last four characters.
- **Not built yet:** the AI Elements component set. The panel uses the existing Sheet, Button and Textarea, and plain text bubbles.
