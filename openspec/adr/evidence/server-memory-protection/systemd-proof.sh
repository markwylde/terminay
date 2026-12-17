#!/bin/bash
# The built server and CLI under a real systemd: what moves out of holders/ at
# a start, and what the server keeps in memory under pressure, before and after
# `terminay daemon host-setup`. Runs as root inside a throwaway container whose
# memory limit stands in for the host's; the repository is mounted at /repo.
set -eu
# The grants are a share of MemTotal, and a container sees the host's. Show it
# 2600 MiB, so the server's share covers what it uses here. The container's
# limit is 1000 MiB so that the pressure comes from that limit: if the real host
# runs short first, its reclaim ignores every grant made inside a container.
awk '/^MemTotal:/{print "MemTotal:       2662400 kB"; next} {print}' /proc/meminfo > /run/meminfo
mount --bind /run/meminfo /proc/meminfo
UNIT=/etc/systemd/system/terminay-server.service
G=/sys/fs/cgroup/system.slice/terminay-server.service
id terminay >/dev/null 2>&1 || useradd -o -u "$(stat -c %u /repo)" -m -s /bin/bash terminay
cat > $UNIT <<U
[Service]
User=terminay
WorkingDirectory=/repo/apps/terminay-server
Environment=HOME=/home/terminay TERMINAY_SESSION_HOLDER=1
ExecStart=/node dist/cli.js start --server-id proof --data-root /home/terminay/data --project-root /home/terminay --http-host 127.0.0.1 --http-port 0 --remote-origin http://127.0.0.1:9123 --expose off
KillSignal=SIGTERM
KillMode=process
OOMPolicy=continue
OOMScoreAdjust=-500
Delegate=cpu memory pids
DelegateSubgroup=server
CPUWeight=1000
U
stat_of() { awk -v k="$1" '$1==k{print $2}' $G/server/memory.stat; }
where() { sed -n 's/^0::.*service//p' "/proc/$1/cgroup"; }
isolation() { journalctl -u terminay-server -o cat --no-pager | grep 'resource isolation' | tail -1; }
# 100 MiB of files read inside server/ stand in for the server's own: those it
# runs from here are already in the host's page cache, charged elsewhere.
pressure() {
	local file="/data/server-$1" before
	dd if=/dev/urandom of="$file" bs=1M count=100 oflag=direct status=none
	bash -c "echo \$\$ > $G/server/cgroup.procs; cat $file $file > /dev/null"
	before=$(stat_of file)
	echo "server group uses $(($(cat $G/server/memory.current) >> 20)) MiB, memory.low $(($(cat $G/server/memory.low) >> 20)) MiB"
	systemd-run --quiet --wait --unit "sibling-$1" bash -c 'for i in 1 2 3; do cat /data/other > /dev/null; done'
	echo "container peaked at $(($(cat /sys/fs/cgroup/memory.peak) >> 20)) of $(($(cat /sys/fs/cgroup/memory.max) >> 20)) MiB"
	echo "server file memory $((before >> 20)) -> $(($(stat_of file) >> 20)) MiB after another service read 1.5 GiB three times"
}
[ -f /data/other ] || dd if=/dev/urandom of=/data/other bs=1M count=1500 oflag=direct status=none

echo "### $(systemctl --version | head -1); a unit and a server without the grants"
systemctl daemon-reload; systemctl start terminay-server; sleep 15
isolation; pressure before

echo "### a holder look-alike and a stray in holders/, then host setup and a restart"
install -d /home/terminay/fake; printf 'setInterval(() => {}, 1000)\n' > /home/terminay/fake/sessionHolderEntry.js
runuser -u terminay -- /node /home/terminay/fake/sessionHolderEntry.js & sleep 1; HOLDER=$(pgrep -f '^/node /home/terminay/fake')
runuser -u terminay -- sleep 4242 & sleep 1; STRAY=$(pgrep -x sleep -a | awk '/4242/{print $1}')
for p in $HOLDER $STRAY; do echo -500 > /proc/$p/oom_score_adj; echo $p > $G/holders/cgroup.procs; done
echo "before: holder $(where $HOLDER) stray $(where $STRAY)"
/node /repo/apps/terminay-cli/dist/cli.js daemon host-setup
systemctl restart terminay-server; sleep 15
systemctl show --property=NeedDaemonReload --value terminay-server.service system.slice | tr "\n" " " | sed "s/^/systemd still to reload: /"; echo
echo "after: holder $(where $HOLDER) score $(cat /proc/$HOLDER/oom_score_adj), stray $(where $STRAY) score $(cat /proc/$STRAY/oom_score_adj)"
isolation
for f in memory.low io.weight; do echo "$f: slice $(cat $G/../$f 2>/dev/null) service $(cat $G/$f) server $(cat $G/server/$f) holders $(cat $G/holders/$f) workload $(cat $G/workload/$f)"; done
pressure after
systemctl stop terminay-server
