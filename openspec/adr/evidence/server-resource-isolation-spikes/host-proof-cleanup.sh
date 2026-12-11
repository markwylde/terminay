#!/bin/bash
# Ends everything host-proof.sh started. Never touches terminay-server.service.
REPO=/var/lib/terminay/Documents/Projects/terminay/.claude/worktrees/server-oom-isolation
WORK=/tmp/claude-999/s/137452328913/scratchpad/proof
UNIT=terminay-oom-proof.service
NODE=$(command -v node)
for root in "$WORK/d1" "$WORK/d2"; do
  [ -d "$root" ] && timeout 60 "$NODE" "$REPO/apps/terminay-server/dist/cli.js" end-sessions --data-root "$root" || true
done
sudo systemctl stop "$UNIT" 2>/dev/null
sudo systemctl kill --kill-whom=all --signal=SIGKILL "$UNIT" 2>/dev/null
sleep 2
sudo rm -f /run/systemd/system/terminay-oom-proof.service
sudo systemctl daemon-reload
sudo systemctl reset-failed "$UNIT" 2>/dev/null
rm -rf "${WORK:?}"
systemctl status "$UNIT" --no-pager 2>&1 | head -3
pgrep -af "server-id oom-proof" || echo "no proof server left"
