#!/bin/bash
# Default-deny outbound firewall: only DNS, loopback, the Docker host network and the hosts in
# /etc/pleach/allowlist.d/*.txt are reachable. Runs as root at container start.
# shortcut: hosts are resolved to IPs once, at start; CDN-backed hosts that rotate IPs need a
# container restart. DNS to any resolver stays open (a possible exfiltration channel).
set -euo pipefail

iptables -F && iptables -X
ipset destroy pleach-allowed 2>/dev/null || true
ipset create pleach-allowed hash:net

for host in $(cat /etc/pleach/allowlist.d/*.txt | sed 's/#.*//' | tr -s ' \t' '\n' | grep -v '^$'); do
  ips=$(dig +short A "$host" | grep -E '^[0-9]+(\.[0-9]+){3}$' || true)
  if [ -z "$ips" ]; then echo "init-firewall: cannot resolve $host" >&2; exit 1; fi
  for ip in $ips; do ipset add pleach-allowed "$ip" -exist; done
done

iptables -A INPUT -i lo -j ACCEPT
iptables -A OUTPUT -o lo -j ACCEPT
iptables -A OUTPUT -p udp --dport 53 -j ACCEPT
iptables -A OUTPUT -p tcp --dport 53 -j ACCEPT
iptables -A INPUT -m state --state ESTABLISHED,RELATED -j ACCEPT
iptables -A OUTPUT -m state --state ESTABLISHED,RELATED -j ACCEPT
# The host network, for the IDE and port forwarding.
host_net=$(ip route | awk '/default/ {print $3}' | sed 's/\.[0-9]*$/.0\/24/')
iptables -A INPUT -s "$host_net" -j ACCEPT
iptables -A OUTPUT -d "$host_net" -j ACCEPT
iptables -A OUTPUT -m set --match-set pleach-allowed dst -j ACCEPT
iptables -P INPUT DROP
iptables -P FORWARD DROP
iptables -P OUTPUT DROP
# Reject instead of silently dropping, so blocked requests fail fast with a clear error.
iptables -A OUTPUT -j REJECT --reject-with icmp-admin-prohibited
if command -v ip6tables >/dev/null; then
  ip6tables -P INPUT DROP 2>/dev/null || true
  ip6tables -P OUTPUT DROP 2>/dev/null || true
  ip6tables -P FORWARD DROP 2>/dev/null || true
fi

# Self-check: an allowlisted host works, anything else does not.
curl -fsS --max-time 10 -o /dev/null https://registry.npmjs.org/ || { echo "init-firewall: allowlisted host unreachable" >&2; exit 1; }
if curl -fsS --max-time 5 -o /dev/null https://example.com/ 2>/dev/null; then echo "init-firewall: example.com reachable, firewall not effective" >&2; exit 1; fi
echo "init-firewall: outbound limited to $(ipset list pleach-allowed | grep -cE '^[0-9]') addresses"
