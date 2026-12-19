#!/bin/bash
# How long does a Node.js event loop in <service>/server stall while the
# workload exhausts memory? $1: "idle" (no workload) | "low" | "min".
set -eu
R=/sys/fs/cgroup; mkdir $R/init; for p in $(cat $R/cgroup.procs); do echo $p > $R/init/cgroup.procs 2>/dev/null || :; done
echo "+memory +cpu" > $R/cgroup.subtree_control
S=$R/system.slice; U=$S/terminay-server.service
mkdir -p $S; echo "+memory +cpu" > $S/cgroup.subtree_control; mkdir $U; echo "+memory +cpu" > $U/cgroup.subtree_control; mkdir $U/server $U/workload
echo 1000 > $U/server/cpu.weight; echo 100 > $U/workload/cpu.weight
[ $1 = idle ] || for g in $S $U $U/server; do echo $((200<<20)) > $g/memory.$1; done
# Copies, so their pages belong to this container and not to the host.
cp /node /data/node; cp /loop.mjs /data/loop.mjs
dd if=/dev/urandom of=/data/server bs=1M count=5 status=none; dd if=/dev/urandom of=/data/other bs=1M count=200 status=none; sync
for f in /data/node /data/server /data/other; do dd if=$f iflag=nocache count=0 status=none; done
( echo $BASHPID > $U/server/cgroup.procs; exec /data/node /data/loop.mjs 30 ) & server=$!
sleep 5
pids=
if [ $1 != idle ]; then
  # Grows to 300 MiB of the 400 and stays there, unless the kernel stops it.
  ( echo $BASHPID > $U/workload/cgroup.procs; exec perl -e 'for (1 .. 150) { push @x, "a" x (2 << 20); select undef, undef, undef, 0.03 } sleep 60' ) 2>/dev/null & pids=$!
  for i in 1 2 3 4; do ( echo $BASHPID > $U/workload/cgroup.procs; while :; do cat /data/other > /dev/null; done ) 2>/dev/null & pids="$pids $!"; done
fi
wait $server && code=0 || code=$?
hog=none; [ -z "$pids" ] || { hog=alive; kill -0 ${pids%% *} 2>/dev/null || hog=killed; }
echo "memory.$1: exit $code; hog $hog; server refaults $(awk '$1=="workingset_refault_file"{print $2}' $U/server/memory.stat); stalled on memory $(awk '/^full/{sub("total=","",$5); print int($5/1000)}' $U/server/memory.pressure) ms; peak $(( $(cat $U/server/memory.peak) >> 20 )) MiB; OOM kills server $(awk '$1=="oom_kill"{print $2}' $U/server/memory.events) workload $(awk '$1=="oom_kill"{print $2}' $U/workload/memory.events)"
[ -z "$pids" ] || kill $pids 2>/dev/null || :
