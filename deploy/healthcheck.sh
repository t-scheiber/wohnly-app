#!/bin/bash
# Health check for the Wohnly API. Cron runs it on the VPS every 2 minutes.
#
#   API doesn't answer on the server     restart the deployed API, send a mail
#   API answers, but not from outside    restart the web server, send a mail
#   everything answers again             send one mail
#
# While a problem lasts, the mail repeats every 30 minutes. Release deployment
# is handled by CI, never by this script.

# Cron starts with a very short PATH.
PATH="$PATH:/usr/local/sbin:/usr/local/bin:/usr/sbin:/sbin"
REPO_DIR="${WOHNLY_REPO_DIR:-/var/www/wohnly}"
STATE_FILE="${WOHNLY_HEALTH_STATE:-/tmp/wohnly-api-health-state}"
HEALTH_URL="http://localhost:3001/api/health"
EXTERNAL_URL="https://api.wohnly.app/api/health"
PM2_APP="wohnly-api"
REPEAT_SECONDS=1800

exec 9>"$STATE_FILE.lock"
flock -n 9 || exit 0  # The previous check is still at work.

status() { curl -s -o /dev/null -w "%{http_code}" --max-time 5 "$1" 2>/dev/null; }

mail() {
  echo "$(date -u +"%Y-%m-%d %H:%M:%S UTC") $1"
  printf '%s\n\nTime: %s\nOn the server: %s\nFrom outside: %s\n' "$2" "$(date -u +"%Y-%m-%d %H:%M:%S UTC")" "$INTERNAL" "$EXTERNAL" |
    node --env-file="$REPO_DIR/apps/api/.env" "$REPO_DIR/deploy/send-alert.mjs" "$1"
}

# The state file holds the time of the last mail and how that problem ended:
# "open", or "fixed" when a restart solved it on the spot.
read -r LAST_MAIL LAST_RESULT < <(cat "$STATE_FILE" 2>/dev/null; echo)
recent() { [ $(($(date +%s) - ${LAST_MAIL:-0})) -lt "$REPEAT_SECONDS" ]; }

# report <open|fixed> <subject> <text>: stays quiet if the last mail is recent,
# unless that one said the problem was fixed and now it isn't.
report() {
  if recent && ! { [ "$1" = open ] && [ "$LAST_RESULT" = fixed ]; }; then return; fi
  echo "$(date +%s) $1" > "$STATE_FILE"
  mail "$2" "$3"
}

INTERNAL=$(status "$HEALTH_URL")
EXTERNAL=$(status "$EXTERNAL_URL")
if [ "$INTERNAL" != 200 ] || [ "$EXTERNAL" != 200 ]; then
  # A deploy or a short network fault passes by itself.
  sleep 20
  INTERNAL=$(status "$HEALTH_URL")
  EXTERNAL=$(status "$EXTERNAL_URL")
fi

if [ "$INTERNAL" = 200 ] && [ "$EXTERNAL" = 200 ]; then
  if [ "$LAST_RESULT" = fixed ]; then
    recent || rm -f "$STATE_FILE"  # Its return was already in the last mail.
  elif [ -f "$STATE_FILE" ]; then
    rm -f "$STATE_FILE"
    mail "The API is back" "The Wohnly API answers again."
  fi
  exit 0
fi

if [ "$INTERNAL" != 200 ]; then
  cd "$REPO_DIR" || exit 1
  pm2 restart "$PM2_APP" --update-env >/dev/null 2>&1 ||
    pm2 start deploy/pm2.api.config.cjs --only "$PM2_APP" --update-env >/dev/null 2>&1
  pm2 save >/dev/null 2>&1
  sleep 5
  INTERNAL=$(status "$HEALTH_URL")
  EXTERNAL=$(status "$EXTERNAL_URL")
  if [ "$INTERNAL" = 200 ]; then
    report fixed "The API was down and is running again" "The API had stopped answering. A restart fixed it."
  else
    report open "The API is down" "The API doesn't answer, and a restart didn't help.

Look at the log:
  ssh vps 'pm2 logs wohnly-api --lines 50 --nostream'"
  fi
  exit 0
fi

# The API is fine, so leave it alone. The web server, DNS, certificate or
# network is at fault. Other sites use the same web server, so restart it only
# as often as a mail goes out.
if recent && [ "$LAST_RESULT" = open ]; then exit 0; fi
systemctl restart caddy 2>/dev/null
sleep 5
EXTERNAL=$(status "$EXTERNAL_URL")
if [ "$EXTERNAL" = 200 ]; then
  report fixed "The API was unreachable and is back" "The API ran, but nobody could reach it. Restarting the web server fixed it."
else
  report open "The API can't be reached from outside" "The API runs, but nobody can reach it. Restarting the web server didn't help. Check DNS, the certificate and the network."
fi
