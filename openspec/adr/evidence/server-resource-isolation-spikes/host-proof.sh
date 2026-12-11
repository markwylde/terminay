#!/bin/bash
# Host proof for ADR-0194 under a throwaway runtime unit. Never touches
# terminay-server.service. Run as the service account with sudo available.
set -u
REPO=/var/lib/terminay/Documents/Projects/terminay/.claude/worktrees/server-oom-isolation
WORK=/tmp/claude-999/s/137452328913/scratchpad/proof
UNIT=terminay-oom-proof.service
UNIT_FILE=/run/systemd/system/$UNIT
CG=/sys/fs/cgroup/system.slice/$UNIT
NODE=$(command -v node)
SP=/tmp/claude-999/s/137452328913/scratchpad
ME=$(id -un)

say() { printf '\n### %s\n' "$*"; }
holders() { "$NODE" "$SP/proof-holders.mjs" "$REPO" "$1"; }
score() { cat "/proc/$1/oom_score_adj" 2>/dev/null || echo gone; }
cgroup_of() { sed -n 's/^0:://p' "/proc/$1/cgroup" 2>/dev/null || echo gone; }
wait_for_holder() {
  for _ in $(seq 60); do
    out=$(holders "$1" 2>/dev/null)
    if echo "$out" | grep -q "$2"; then echo "$out"; return 0; fi
    sleep 1
  done
  echo "no holder matching $2 after 60s"; holders "$1"; return 1
}

write_unit() { # $1 data root, $2 isolation on|off
  {
    echo "[Unit]"
    echo "Description=Terminay OOM isolation proof (throwaway)"
    echo "[Service]"
    echo "Type=simple"
    echo "User=$ME"
    echo "Group=$ME"
    echo "WorkingDirectory=$REPO/apps/terminay-server"
    echo "Environment=HOME=$WORK TERMINAY_SESSION_HOLDER=1"
    echo "ExecStart=$NODE dist/cli.js start --server-id oom-proof --data-root $1 --project-root $WORK --http-host 127.0.0.1 --http-port 0 --remote-origin http://127.0.0.1:9123 --expose off"
    echo "KillSignal=SIGTERM"
    echo "KillMode=process"
    if [ "$2" = on ]; then
      echo "OOMPolicy=continue"
      echo "OOMScoreAdjust=-500"
      echo "Delegate=cpu memory pids"
      echo "DelegateSubgroup=server"
      echo "CPUWeight=1000"
      echo "MemoryMax=2G"
    fi
    echo "TimeoutStopSec=15s"
  } | sudo tee "$UNIT_FILE" >/dev/null
  sudo systemctl daemon-reload
}

mkdir -p "$WORK"
say "systemd $(systemctl --version | head -1)"

say "Phase 1: a unit as an older release wrote it"
write_unit "$WORK/d1" off
sudo systemctl start "$UNIT"
wait_for_holder "$WORK/d1" "$UNIT" || exit 1
H1=$(holders "$WORK/d1" | awk 'NR==1{print $1}')
S1=$(holders "$WORK/d1" | awk 'NR==1{split($3,a,":"); print a[2]}')
echo "holder $H1 cgroup=$(cgroup_of "$H1") score=$(score "$H1")"
echo "shell  $S1 cgroup=$(cgroup_of "$S1") score=$(score "$S1")"
systemctl show "$UNIT" -p OOMPolicy -p Delegate

say "Phase 2: the unit repaired with the isolation directives and restarted"
write_unit "$WORK/d1" on
sudo systemctl restart "$UNIT"
sleep 5
systemctl show "$UNIT" -p OOMPolicy -p Delegate -p DelegateSubgroup -p CPUWeight -p ActiveState
journalctl -u "$UNIT" --since "-30s" -o cat | grep -E "resource isolation|holder" | tail -8
MAIN=$(systemctl show -p MainPID --value "$UNIT")
echo "server $MAIN cgroup=$(cgroup_of "$MAIN") score=$(score "$MAIN")"
echo "old holder $H1 alive=$( [ -d /proc/$H1 ] && echo yes || echo no) cgroup=$(cgroup_of "$H1")"
echo "old shell  $S1 alive=$( [ -d /proc/$S1 ] && echo yes || echo no) cgroup=$(cgroup_of "$S1")"
echo "subtree_control: $(cat $CG/cgroup.subtree_control)"
for g in server holders workload; do echo "$g/cpu.weight=$(cat $CG/$g/cpu.weight 2>/dev/null)"; done
echo "workload/memory.high=$(cat $CG/workload/memory.high) (2G*80%=$((2*1024*1024*1024*80/100)))"
ls "$CG" | grep -vE '^(cgroup|memory|cpu|pids|io|rdma|misc|hugetlb)\.'

say "Phase 3: a fresh data root under the isolated unit"
sudo systemctl stop "$UNIT"
write_unit "$WORK/d2" on
sudo systemctl start "$UNIT"
wait_for_holder "$WORK/d2" "/holders" || exit 1
H2=$(holders "$WORK/d2" | awk 'NR==1{print $1}')
S2=$(holders "$WORK/d2" | awk 'NR==1{split($3,a,":"); print a[2]}')
MAIN=$(systemctl show -p MainPID --value "$UNIT")
echo "server $MAIN cgroup=$(cgroup_of "$MAIN") score=$(score "$MAIN")"
echo "holder $H2 cgroup=$(cgroup_of "$H2") score=$(score "$H2")"
echo "shell  $S2 cgroup=$(cgroup_of "$S2") score=$(score "$S2") exe=$(readlink /proc/$S2/exe)"
echo "adopted/ from phase 2 still holds: $(cat $CG/adopted/cgroup.procs 2>/dev/null | tr '\n' ' ')"

say "Phase 4: a memory hog in a terminal, throttled by memory.high"
read -r _ HOG < <("$NODE" "$SP/proof-spawn.mjs" "$REPO" "$WORK/d2" hog /bin/sh -c 'exec tail /dev/zero')
echo "hog $HOG cgroup=$(cgroup_of "$HOG") score=$(score "$HOG")"
sleep 20
HOGCG=/sys/fs/cgroup$(cgroup_of "$HOG")
echo "hog alive=$( [ -d /proc/$HOG ] && echo yes || echo no)"
echo "workload memory.current=$(cat $CG/workload/memory.current) high=$(cat $CG/workload/memory.high)"
grep -E '^(high|oom|oom_kill) ' "$CG/workload/memory.events"
echo "server active=$(systemctl show -p ActiveState --value "$UNIT") main=$(systemctl show -p MainPID --value "$UNIT")"

say "Phase 5: throttle lifted, the unit's MemoryMax=2G is reached"
echo max > "$CG/workload/memory.high"
for _ in $(seq 60); do [ -d "/proc/$HOG" ] || break; sleep 1; done
echo "hog alive=$( [ -d /proc/$HOG ] && echo yes || echo no)"
grep -E '^(oom|oom_kill) ' "$CG/memory.events"
echo "server active=$(systemctl show -p ActiveState --value "$UNIT") main=$(systemctl show -p MainPID --value "$UNIT") (was $MAIN)"
echo "holder $H2 alive=$( [ -d /proc/$H2 ] && echo yes || echo no); shell $S2 alive=$( [ -d /proc/$S2 ] && echo yes || echo no)"
journalctl -u "$UNIT" --since "-90s" -o cat | grep -iE "oom|killed|Failed with result" | tail -5
sudo journalctl -k --since "-90s" -o cat | grep -E "Killed process|oom-kill:" | tail -3
holders "$WORK/d2"
