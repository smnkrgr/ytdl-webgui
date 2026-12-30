#!/bin/bash
# Runs once per container start (LSIO custom-cont-init.d hook). Adds a
# frequent, cheap check for a trigger file dropped by ytdl-webgui whenever a
# new entry is added - only runs a real ytdl-sub pass (and therefore only
# hits YouTube) when that trigger is actually present.
#
# Two non-obvious pitfalls, found the hard way:
#
# 1. The crontab busybox crond actually reads is /etc/crontabs/<user>, NOT
#    /config/crontabs/<user> - despite /config/crontabs/<user> existing,
#    looking plausible, and being where the universal-cron mod's own single
#    managed line visibly lives. Appending to the /config copy is a silent
#    no-op; it never reaches the live cron daemon. Writing directly to
#    /etc/crontabs/abc is what actually works.
#
# 2. Forcing crond to pick up the change requires killing and letting s6
#    respawn it (busybox crond reads its crontab once at its own startup and
#    does not watch for file changes). `pkill -x crond` looks right but
#    silently matches nothing - busybox is a multi-call binary, so the
#    process's comm name isn't "crond". Use `pkill -f 'busybox crond'`
#    (full command-line match) instead.
set -e

WATCHER_LINE="*/2 * * * * /config/watch-trigger.sh"
CRONTAB_FILE="/etc/crontabs/abc"

CRONTAB_CHANGED=0
if ! grep -qF "$WATCHER_LINE" "$CRONTAB_FILE" 2>/dev/null; then
  echo "$WATCHER_LINE" >> "$CRONTAB_FILE"
  CRONTAB_CHANGED=1
fi

if [ "$CRONTAB_CHANGED" = "1" ]; then
  pkill -f 'busybox crond' 2>/dev/null || true
fi

cat > /config/watch-trigger.sh << 'SCRIPT'
#!/bin/bash
if [ -f /config/.trigger-download ]; then
  rm -f /config/.trigger-download
  cd /config && ytdl-sub sub subscriptions.yaml >> /config/.cron.log 2>&1
fi
SCRIPT
chmod +x /config/watch-trigger.sh
