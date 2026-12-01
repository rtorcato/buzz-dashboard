#!/bin/sh
# Start Hive on this computer and open the setup page in your browser, with
# the one-time setup token already filled in. macOS and Linux.
#
#   ./scripts/install.sh
#
# Safe to run again: it rebuilds and starts the stack, and if setup is already
# finished it opens the dashboard instead. It never needs sudo and never
# downloads and runs anything. It only targets this machine (localhost); for a
# server or homelab install, follow the README instead.
set -eu

CONTAINER=buzz-dashboard-dashboard-1
BASE_URL=http://localhost:3000
WAIT_S=${HIVE_INSTALL_WAIT:-180}

say() { printf '%s\n' "$*"; }
fail() {
  printf '\n%s\n' "$*" >&2
  exit 1
}

cd "$(dirname "$0")/.."
[ -f compose.yaml ] || fail "Can't find compose.yaml. Run this from inside the buzz-dashboard folder."

# 1. Docker must be installed and running.
if ! command -v docker >/dev/null 2>&1; then
  fail "Docker isn't installed. Install Docker Desktop from
https://www.docker.com/products/docker-desktop/ then run this again."
fi
if ! docker info >/dev/null 2>&1; then
  if [ "$(uname -s)" = Darwin ] && open -Ra Docker >/dev/null 2>&1; then
    say "Starting Docker Desktop…"
    open -a Docker
    n=0
    until docker info >/dev/null 2>&1; do
      n=$((n + 2))
      [ "$n" -ge 120 ] && fail "Docker Desktop didn't start within 2 minutes. Open it, wait until it says it's running, then run this again."
      sleep 2
    done
  else
    fail "Docker is installed but not running. Start Docker (open Docker Desktop, or run 'sudo systemctl start docker' on Linux), then run this again."
  fi
fi
docker compose version >/dev/null 2>&1 ||
  fail "This needs Docker Compose v2 ('docker compose'). Update Docker Desktop, or install the compose plugin, then run this again."

# 2. An env file. Empty is fine: the setup page asks for the relay settings
# and saves them. Never overwrite one that exists.
if [ ! -f .env ]; then
  say "# Settings for Hive. The setup page fills these in for you; see .env.example." >.env
  chmod 600 .env
fi

# 3. Build and start. The first build takes a few minutes.
say "Building and starting Hive (the first time takes a few minutes)…"
docker compose up -d --build dashboard

# The token is printed once each time the server starts. Read only this run's
# logs, so a token from an earlier start never comes back.
token_line() {
  docker logs --since "$1" "$CONTAINER" 2>&1 | grep 'setup token:' | tail -n 1
}
started_at() { docker inspect -f '{{.State.StartedAt}}' "$CONTAINER"; }
healthy() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS -m 2 "$BASE_URL/api/health" >/dev/null 2>&1
  else
    wget -q -T 2 -O /dev/null "$BASE_URL/api/health" >/dev/null 2>&1
  fi
}

# A token lives 60 minutes. If the container has been up longer than ~55 of
# them, restart it for a fresh one; setup is still open, so nothing is lost.
since=$(started_at)
if [ -n "$(token_line "$since")" ] && [ -z "$(token_line 55m)" ]; then
  say "The last setup token is about to run out. Restarting for a new one…"
  docker compose restart dashboard >/dev/null
  since=$(started_at)
fi

say "Waiting for Hive to start…"
line=""
n=0
while :; do
  line=$(token_line "$since")
  [ -n "$line" ] && break
  # Up and answering, but no token: setup is already finished. The token is
  # logged before the server answers, so one more look settles it.
  if healthy; then
    sleep 1
    line=$(token_line "$since")
    break
  fi
  n=$((n + 1))
  [ "$n" -ge "$WAIT_S" ] && fail "Hive didn't start within $WAIT_S seconds. See what went wrong with:
  docker logs $CONTAINER"
  sleep 1
done

if [ -n "$line" ]; then
  token=$(printf '%s\n' "$line" | sed -n 's/.*setup token: \([0-9A-Z-]*\).*/\1/p')
  [ -n "$token" ] || fail "Couldn't read the setup token. Find it with:
  docker logs $CONTAINER 2>&1 | grep \"setup token\""
  url="$BASE_URL/setup?token=$token"
  label="the setup page"
else
  url="$BASE_URL/"
  label="Hive"
fi

# 4. Open the browser. Print the link only when there's no way to open it.
if command -v open >/dev/null 2>&1 && [ "$(uname -s)" = Darwin ]; then
  open "$url"
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$url" >/dev/null 2>&1 &
else
  say "Open this link in your browser (it works once, for 60 minutes):"
  say "  $url"
  exit 0
fi
say "Opened $label in your browser. If nothing appeared, go to $BASE_URL"
