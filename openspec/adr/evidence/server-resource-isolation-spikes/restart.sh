#!/bin/bash
# Run 1: create sessions/s2 holding a long sleeper, then fail so systemd restarts us.
# Run 2: report placement and that the sleeper survived, then exit 0.
LOG=/tmp/claude-999/s/137452328913/scratchpad/spike/restart.log
CG=/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup)
ROOT=$(dirname "$CG")
MARK=/tmp/claude-999/s/137452328913/scratchpad/spike/restart.mark
if [ ! -e "$MARK" ]; then
  touch "$MARK"
  {
    echo "run1 cg=$(cat /proc/self/cgroup)"
    echo "+cpu +memory +pids" > "$ROOT/cgroup.subtree_control" && echo run1 SUBTREE_OK
    mkdir -p "$ROOT/sessions/s2"
  } >> "$LOG" 2>&1
  setsid bash -c 'echo $$ > '"$ROOT"'/sessions/s2/cgroup.procs; exec sleep 120' </dev/null >/dev/null 2>&1 &
  sleep 0.5
  echo "run1 sleeper=$!" >> "$LOG"
  exit 3
fi
{
  echo "run2 cg=$(cat /proc/self/cgroup)"
  echo "run2 subtree=$(cat "$ROOT/cgroup.subtree_control")"
  echo "run2 s2 procs=$(cat "$ROOT/sessions/s2/cgroup.procs" | tr '\n' ' ')"
  echo "run2 server procs=$(cat "$CG/cgroup.procs" | tr '\n' ' ')"
} >> "$LOG" 2>&1
echo 1 > "$ROOT/sessions/s2/cgroup.kill" && echo "run2 CGROUP_KILL_OK" >> "$LOG"
exit 0
