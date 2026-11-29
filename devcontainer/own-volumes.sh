#!/bin/bash
# Gives the node user the Docker volumes mounted inside the workspace (e.g. a node_modules volume),
# which Docker creates owned by root. Touches only mount points under /workspaces that are
# still empty and owned by root, so it cannot be used to take over other files.
set -euo pipefail
awk '{print $5}' /proc/self/mountinfo | grep '^/workspaces/' | while read -r dir; do
  if [ "$(stat -c %u "$dir")" = 0 ] && [ -z "$(ls -A "$dir")" ]; then chown node:node "$dir" && echo "own-volumes: $dir"; fi
done
