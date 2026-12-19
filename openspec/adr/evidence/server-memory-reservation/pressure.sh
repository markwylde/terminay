#!/bin/bash
# Does protection on <service>/server survive memory that cannot be evicted?
# $1: "low" | "min". Runs in a throwaway container whose memory limit, with no
# swap, stands in for the host's memory.
set -eu
R=/sys/fs/cgroup; mkdir $R/init; for p in $(cat $R/cgroup.procs); do echo $p > $R/init/cgroup.procs 2>/dev/null || :; done
echo +memory > $R/cgroup.subtree_control
S=$R/system.slice; U=$S/terminay-server.service
mkdir -p $S; echo +memory > $S/cgroup.subtree_control; mkdir $U; echo +memory > $U/cgroup.subtree_control; mkdir $U/server $U/workload
for g in $S $U $U/server; do echo $((128<<20)) > $g/memory.$1; done
stat() { awk -v k="$1" '$1==k{print $2}' $U/server/memory.stat; }
dd if=/dev/urandom of=/data/server bs=1M count=100 status=none; dd if=/dev/urandom of=/data/other bs=1M count=100 status=none; sync
# Drop both from the cache, so that whoever reads them next is charged for them.
for f in /data/server /data/other; do dd if=$f iflag=nocache count=0 status=none; done
( echo $BASHPID > $U/server/cgroup.procs; cat /data/server /data/server > /dev/null )
before=$(( $(stat file) >> 20 )); refaults=$(stat workingset_refault_file)
# The workload: anonymous memory that grows to 340 MiB of the 400, which leaves
# less than the server's share, and a reader that keeps asking for more.
( echo $BASHPID > $U/workload/cgroup.procs; exec perl -e 'for (1 .. 170) { push @x, "a" x (2 << 20); select undef, undef, undef, 0.03 } sleep 60' ) 2>/dev/null & hog=$!
( echo $BASHPID > $U/workload/cgroup.procs; while :; do cat /data/other > /dev/null; done ) 2>/dev/null & reader=$!
worst=0; passes=0; end=$(( SECONDS + 15 ))
while [ $SECONDS -lt $end ]; do
  t0=$(date +%s%N)
  ( echo $BASHPID > $U/server/cgroup.procs; exec timeout 20 cat /data/server > /dev/null ) || :
  ms=$(( ($(date +%s%N) - t0) / 1000000 )); passes=$((passes + 1)); [ $ms -le $worst ] || worst=$ms
  sleep 0.2
done
hogstate=alive; kill -0 $hog 2>/dev/null || hogstate=killed
echo "memory.$1: server file memory ${before} -> $(( $(stat file) >> 20 )) MiB; refaulted pages $(( $(stat workingset_refault_file) - refaults )); worst pass ${worst} ms of ${passes}; breaches $(awk '$1=="low"{print $2}' $U/server/memory.events); workload hog ${hogstate}; OOM kills in server $(awk '$1=="oom_kill"{print $2}' $U/server/memory.events), workload $(awk '$1=="oom_kill"{print $2}' $U/workload/memory.events)"
kill $hog $reader 2>/dev/null || :
