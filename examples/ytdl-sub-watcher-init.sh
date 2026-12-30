#!/bin/bash
# Runs once per container start (LSIO custom-cont-init.d hook, after the
# universal-cron mod has (re)written its own single crontab line). Adds a
# frequent, cheap check for a trigger file dropped by ytdl-webgui whenever
# a new entry is added - only runs a real ytdl-sub pass (and therefore only
# hits YouTube) when that trigger is actually present.
set -e

WATCHER_LINE="*/2 * * * * /config/watch-trigger.sh"
CRONTAB_FILE="/config/crontabs/abc"

if ! grep -qF "$WATCHER_LINE" "$CRONTAB_FILE" 2>/dev/null; then
  echo "$WATCHER_LINE" >> "$CRONTAB_FILE"
fi

cat > /config/watch-trigger.sh << 'SCRIPT'
#!/bin/bash
if [ -f /config/.trigger-download ]; then
  rm -f /config/.trigger-download
  cd /config && ytdl-sub sub subscriptions.yaml >> /config/.cron.log 2>&1
fi
SCRIPT
chmod +x /config/watch-trigger.sh
