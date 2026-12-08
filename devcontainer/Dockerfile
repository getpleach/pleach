# Pleach sandbox: the same toolchain for humans and agents, outbound network limited to an
# allowlist, no secrets (docs/design.md §13, §14). Everything is pinned; bump versions together
# with their checksums.
FROM node:24-bookworm@sha256:49f7adaf9f1574bc45c20ea317139b39a59d7e758d0e93745e112fd85cb42623

ARG TARGETARCH
# Optional agent, e.g. AGENT=claude-code: installs it and enables its network allowlist.
ARG AGENT=

RUN apt-get update \
 && apt-get install -y --no-install-recommends iptables ipset dnsutils iproute2 sudo python3-venv ca-certificates curl gnupg \
 && curl -fsSL https://packages.adoptium.net/artifactory/api/gpg/key/public | gpg --dearmor -o /usr/share/keyrings/adoptium.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/adoptium.gpg] https://packages.adoptium.net/artifactory/deb bookworm main" > /etc/apt/sources.list.d/adoptium.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends temurin-25-jdk \
 && rm -rf /var/lib/apt/lists/*
ENV JAVA_HOME=/usr/lib/jvm/temurin-25-jdk-${TARGETARCH}

# Maven 3.10.0
RUN curl -fsSLo /tmp/maven.tgz https://archive.apache.org/dist/maven/maven-3/3.10.0/binaries/apache-maven-3.10.0-bin.tar.gz \
 && echo "908b1501bfb420bf7c8affb855534a9c407fd6099367bfb9f2f2dcb8e9799102bffb84518cde74c679bd76870247c6528683abdd620581bffa90f95d92d175aa  /tmp/maven.tgz" | sha512sum -c - \
 && tar -xzf /tmp/maven.tgz -C /opt && ln -s /opt/apache-maven-3.10.0/bin/mvn /usr/local/bin/mvn && rm /tmp/maven.tgz

# gitleaks 8.30.1 (secrets slot)
RUN case "$TARGETARCH" in \
      amd64) arch=x64; sum=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb ;; \
      arm64) arch=arm64; sum=e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080 ;; \
      *) echo "unsupported arch $TARGETARCH" >&2; exit 1 ;; \
    esac \
 && curl -fsSLo /tmp/gitleaks.tgz "https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_${arch}.tar.gz" \
 && echo "$sum  /tmp/gitleaks.tgz" | sha256sum -c - \
 && tar -xzf /tmp/gitleaks.tgz -C /usr/local/bin gitleaks && rm /tmp/gitleaks.tgz

# OSV-Scanner 2.7.1 (dependencies slot)
RUN case "$TARGETARCH" in \
      amd64) sum=fb7dab19a8bd9bbe5c3189f09d4b7ee1820c9553a23bac202648a56efd2f6ee8 ;; \
      arm64) sum=983d22fbad9724514e3fcc6acc83b5fa64c5ffa6b0d9f510028f22c1b223ff81 ;; \
      *) echo "unsupported arch $TARGETARCH" >&2; exit 1 ;; \
    esac \
 && curl -fsSLo /usr/local/bin/osv-scanner "https://github.com/google/osv-scanner/releases/download/v2.7.1/osv-scanner_linux_${TARGETARCH}" \
 && echo "$sum  /usr/local/bin/osv-scanner" | sha256sum -c - \
 && chmod 755 /usr/local/bin/osv-scanner

# Semgrep 1.187.0 (sast slot). shortcut: its Python dependencies are not hash-pinned; add a
# requirements file with --require-hashes if the image becomes a release artifact.
RUN python3 -m venv /opt/semgrep && /opt/semgrep/bin/pip install --no-cache-dir semgrep==1.187.0 \
 && ln -s /opt/semgrep/bin/semgrep /usr/local/bin/semgrep

# Firewall and volume ownership: root-owned scripts outside the workspace; they are the only
# commands the node user may run as root.
COPY init-firewall.sh own-volumes.sh /usr/local/bin/
COPY allowlist.txt /etc/pleach/allowlist.d/00-core.txt
COPY agents/ /etc/pleach/agents/
RUN chmod 755 /usr/local/bin/init-firewall.sh /usr/local/bin/own-volumes.sh \
 && echo "node ALL=(root) NOPASSWD: /usr/local/bin/init-firewall.sh, /usr/local/bin/own-volumes.sh" > /etc/sudoers.d/pleach-firewall \
 && chmod 0440 /etc/sudoers.d/pleach-firewall

# npm 12 skips dependency install scripts unless allowed; Claude Code's postinstall fetches its binary (#73).
RUN if [ -n "$AGENT" ]; then \
      test -f "/etc/pleach/agents/$AGENT.txt" || { echo "unknown AGENT $AGENT" >&2; exit 1; }; \
      cp "/etc/pleach/agents/$AGENT.txt" "/etc/pleach/allowlist.d/10-$AGENT.txt"; \
      if [ "$AGENT" = claude-code ]; then npm install -g --allow-scripts=@anthropic-ai/claude-code @anthropic-ai/claude-code@2.1.332; fi; \
    fi

USER node
