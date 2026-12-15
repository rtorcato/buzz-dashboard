---
title: Jobs listener (Mac side)
---

# Jobs listener

Phase 2 of the Jobs page ([#108](https://github.com/rtorcato/buzz-dashboard/issues/108)) lets the owner run, dry-run, pause and resume a hive job. The dashboard runs on the homelab and can't reach launchd, so each action is one owner-signed Buzz message, and a small listener on the Mac acts on it. This page is the contract the listener implements. The dashboard side is `src/lib/jobs-command.ts` and `POST /api/jobs/command`.

## Setup

Set `JOBS_CONTROL_CHANNEL` on the dashboard to the id of a private channel only the owner and the Mac's agent can post in. Without it the route answers 503.

## The message

A kind `9` message in that channel, signed by an owner key:

| Tag | Value |
|---|---|
| `h` | the control channel id |
| `jobs-cmd` | `run`, `dry-run`, `pause` or `resume` |
| `job` | a launchd label, `xyz.buzz.fizz.<name>` |
| `nonce` | a random id, unique per message |

`content` is `jobs <action> <job>`, plus `: <reason>` for a pause with a reason. No other tags.

## What the listener must check, in order

1. The event `id` and `sig` are valid, `pubkey` is an owner key (the same list as the dashboard's `BUZZ_OWNER_PUBKEY`), and `kind` is 9 in the control channel. Ignore everything else.
2. `created_at` is within 5 minutes of now.
3. The `nonce` and `id` haven't been seen. Keep seen ids on disk, so a restart can't replay a command.
4. `job` matches `^xyz\.buzz\.fizz\.[a-z0-9][a-z0-9-]{0,63}$` and is a label in `config/launchd/` in buzz-nest. Never pass any other string to `launchctl`.

## Actions

| Action | Does |
|---|---|
| `run` | `launchctl kickstart gui/<uid>/<job>` |
| `dry-run` | run the job's script with `--dry-run` when it supports it, capture stdout (trimmed, secrets masked as `jobs_feed.sh` does) |
| `pause` | `launchctl disable` then `bootout` the job, so a reboot doesn't bring it back, and record it in the paused list with the reason |
| `resume` | `launchctl enable` then `bootstrap` it again, and drop it from the paused list |

The listener never edits a plist. Schedule and env changes go through a buzz-nest PR.

## The reply

Post one kind 9 reply in the control channel, signed by the Mac's agent key, tagged `e` with the command's event id: `ok <action> <job>`, or `failed <action> <job>: <why>` (one line, masked). A dry run's output goes in the reply content, capped at 4 KB. The Jobs page shows *Waiting on M4* until it sees the reply, and *No reply* after the timeout.

## Not here

The dashboard never holds a key that can send these messages. Editing a schedule is not a command.
