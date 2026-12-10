---
title: Guided snippets
sidebar_position: 11
---

# Guided snippets

**Settings → Sources → Connect an agent** gives eight platforms a ready-made snippet, tagged **Guided** in the picker. Every other platform is tagged **Webhook** and gets the generic `curl` POST from [Event ingest](./event-ingest.md#posting-an-event) with its own name filled in. Every platform also gets two more tabs: **Environment**, which sets `HIVE_EVT_URL` and `HIVE_EVT_TOKEN`, and **curl test**, which posts one note so the Waiting step can see the agent. Codex, Cursor and Gemini CLI get a **Token file** tab as well (see below).

Each snippet fills in your dashboard's `/api/events` URL, the agent name (`agent`) and its agent ID (`agentId`). Use the same agent ID every time. The dashboard uses it to tell agents apart.

| Platform | Where it goes | When it posts | `kind` |
|---|---|---|---|
| Claude Code | `~/.claude/settings.json`, a `Stop` hook | After each turn | `turn` |
| Codex | `~/.codex/config.toml`, `notify` | After each turn | `turn` |
| Cursor | `~/.cursor/hooks.json`, a `stop` hook | When the agent finishes | `turn` |
| Gemini CLI | `~/.gemini/settings.json`, an `AfterAgent` hook | After each turn | `turn` |
| GitHub Actions | A workflow step | When the job ends, even on failure | `workflow` |
| Python script | Your script | When you call it | `note` |
| Node script | Your script | When you call it | `note` |
| Shell or cron | The end of your job | When the job ends | `note` |

## Where the token goes

The Codex, Cursor and Gemini CLI hooks can't count on an environment variable. By default, Codex's `shell_environment_policy` drops variables with `TOKEN` in their names from the commands it starts. Gemini CLI runs hooks with a cleaned-up environment. Either way, a token that lives only in your shell might never reach the hook.

So those hooks read the token from a file. Run the **Token file** tab once on the machine where the agent runs. It writes `~/.config/buzz-dashboard/hive-evt.curlrc`, a curl config file that holds the `Authorization` header, readable only by you (mode 600). The hook passes it to curl with `-K`, so the token is never in the hook command, never in a config file you might share, and never in the process list (`ps`) while the hook runs. All three platforms share the file, so one agent per machine is enough to set it up. To rotate the token, run the tab again.

The Python, Node and shell snippets read the token from `HIVE_EVT_TOKEN` and never inline it. Set it from the **Environment** tab or your secret store. GitHub Actions reads the `HIVE_EVT_TOKEN` repository secret.

A second agent on a platform skips the token step. Its snippet then has the placeholder `$HIVE_EVT_TOKEN`. Where that variable is set, the snippet works as is, and the **Token file** tab writes it to the file. On a new machine, replace the placeholder with the token you saved.

Every hook command gives up after 10 seconds and never fails the agent's turn, so a dashboard that's down can't stall the agent.

## Codex

Add the `notify` line to `~/.codex/config.toml` at the top level, before any `[table]`. Codex runs it after every turn (`agent-turn-complete`) and adds the turn's JSON as one more argument. The snippet runs `curl` through `sh -c` and ignores that argument. If you already have a `notify` program, call it from the same `sh -c` instead of keeping two lines. TOML allows only one `notify` key.

Reference: [Codex advanced config, notify](https://developers.openai.com/codex/config-advanced).

## Cursor

Merge the snippet into `~/.cursor/hooks.json` (`"version": 1`). The `stop` hook runs when the agent loop finishes. Cursor reads the hook's stdout as JSON, so the command prints `{}` after the POST.

:::warning Use the user-level file

Put the snippet in `~/.cursor/hooks.json` in your home directory, not in a project's `.cursor/hooks.json`. A project file usually gets committed, and the hook then posts as this agent for everyone who opens the repo. Keep the token out of the project too: the hook reads it from your token file, so never paste it into the command.

:::

Reference: [Cursor hooks](https://cursor.com/docs/agent/hooks).

## Gemini CLI

Merge the `hooks` key into `~/.gemini/settings.json`. `AfterAgent` fires once per turn after the final response. Gemini CLI parses stdout as JSON, and any other text breaks parsing, so the command sends `curl`'s output to `/dev/null` and prints `{}`. Gemini CLI asks you to trust a new hook before it first runs. `/hooks panel` lists the hook as `buzz-dashboard`.

Google now points Gemini CLI users to Antigravity CLI. The snippet follows the Gemini CLI hooks docs.

Reference: [Gemini CLI hooks](https://geminicli.com/docs/hooks/).

## Scripts

- **Python** uses `requests` (`pip install requests`) and raises if the dashboard rejects the event.
- **Node** needs Node 18 or later for `fetch` and `AbortSignal.timeout`. Put it in an `.mjs` file, or an ES module, so top-level `await` works.
- **Shell** is one `curl` line (curl 7.82 or later for `--json`). In a crontab, `%` means a newline, so call a script that holds the line rather than pasting it into the crontab.

Change `kind` and `title` to suit the job, for example `"kind": "failed_turn"`. See [Event ingest](./event-ingest.md#posting-an-event) for every field.
