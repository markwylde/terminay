#!/bin/bash
# Does memory.low on <service>/server survive pressure from a sibling service?
# $1: "none" | "leaf" | "leaf+unit" | "leaf+unit+slice". Runs in a throwaway
# container whose memory limit stands in for the host's memory.
set -eu
R=/sys/fs/cgroup; mkdir $R/init; for p in $(cat $R/cgroup.procs); do echo $p > $R/init/cgroup.procs 2>/dev/null || :; done
echo +memory > $R/cgroup.subtree_control
S=$R/system.slice; U=$S/terminay-server.service; D=$S/docker-x.scope
mkdir -p $S; echo +memory > $S/cgroup.subtree_control; mkdir $U $D; echo +memory > $U/cgroup.subtree_control; mkdir $U/server $U/workload
low=$((128<<20))
case $1 in *leaf*) echo $low > $U/server/memory.low;; esac
case $1 in *unit*) echo $low > $U/memory.low;; esac
case $1 in *slice*) echo $low > $S/memory.low;; esac
# The server's file-backed memory: 100 MiB on disk, read in.
dd if=/dev/urandom of=/data/server bs=1M count=100 status=none; dd if=/dev/urandom of=/data/other bs=1M count=900 status=none; sync
( echo $BASHPID > $U/server/cgroup.procs; cat /data/server /data/server > /dev/null )
before=$(awk '$1=="file"{print int($2/1048576)}' $U/server/memory.stat)
( echo $BASHPID > $D/cgroup.procs; for i in 1 2 3; do cat /data/other > /dev/null; done )
after=$(awk '$1=="file"{print int($2/1048576)}' $U/server/memory.stat)
echo "$1: server file memory ${before} MiB -> ${after} MiB after sibling pressure"
