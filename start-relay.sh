#!/usr/bin/env bash
set -euo pipefail
export PATH="/root/.local/bin:/root/.local/share/pnpm/bin:/usr/local/bin:/usr/bin:/bin"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_DIR="${RELAY_DATA_DIR:-/root/.local/share/discord-tmux-relay}"

if [[ ! -s "$DATA_DIR/discord-token" ]]; then
  echo "Error: $DATA_DIR/discord-token is missing or empty." >&2
  exit 1
fi

if tmux has-session -t discord-relay 2>/dev/null; then
  echo "tmux session 'discord-relay' is already running."
  exit 0
fi

tmux new-session -d -s discord-relay \
  "export PATH=/root/.local/bin:/root/.local/share/pnpm/bin:/usr/local/bin:/usr/bin:/bin; cd '$SCRIPT_DIR' && while true; do /usr/bin/flock -n '$DATA_DIR/relay.lock' npm start; sleep 5; done"

echo "Started tmux session 'discord-relay'."
