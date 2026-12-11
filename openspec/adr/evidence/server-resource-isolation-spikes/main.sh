#!/bin/bash
# Runs as User=terminay inside a transient unit with Delegate=yes DelegateSubgroup=server
exec > /tmp/claude-999/s/137452328913/scratchpad/spike/out.log 2>&1
set -x
cat /proc/self/cgroup
CG=/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup)
ROOT=$(dirname "$CG")
ls -l "$ROOT" | grep -E "cgroup.procs|cgroup.subtree_control|cgroup.threads|memory.max|memory.oom.group"
cat /proc/self/oom_score_adj; nice
cat "$ROOT/cgroup.controllers" "$ROOT/cgroup.subtree_control"
echo "+cpu +memory +pids" > "$ROOT/cgroup.subtree_control" && echo SUBTREE_OK
mkdir -p "$ROOT/sessions" && echo "+cpu +memory +pids" > "$ROOT/sessions/cgroup.subtree_control" && echo SESS_SUBTREE_OK
echo 50 > "$ROOT/sessions/cpu.weight" && echo WEIGHT_OK
echo 1000 > "$CG/cpu.weight" && echo SERVER_WEIGHT_OK
mkdir -p "$ROOT/sessions/s1"
echo 1 > "$ROOT/sessions/s1/memory.oom.group" && echo OOMGROUP_OK
echo 64M > "$ROOT/sessions/s1/memory.max" && echo MAX_OK
bash -c 'echo $$ > '"$ROOT"'/sessions/s1/cgroup.procs && echo MOVED; cat /proc/self/cgroup; echo 0 > /proc/self/oom_score_adj && cat /proc/self/oom_score_adj; renice -n 0 -p $$; echo -600 > /proc/self/oom_score_adj || echo LOWER_DENIED; exec python3 -c "x=bytearray(512*1024*1024); print(\"ALLOC_SURVIVED\")"'
echo "hog exit=$?"
cat "$ROOT/sessions/s1/memory.events"
echo SERVER_STILL_ALIVE
