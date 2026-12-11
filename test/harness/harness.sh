#!/bin/sh
# Local stand-in for the website image (website/Dockerfile), without Docker:
# Homebrew nginx + php-fpm serving the same files from the same config.
#
#   signerapp/test/harness/harness.sh start [--no-build]   build, assemble, start
#   signerapp/test/harness/harness.sh stop                  stop what start started
#   signerapp/test/harness/harness.sh status
#
# start runs `node website/build.mjs` and `npm run build` (skip with --no-build),
# then assembles run/ the way the Dockerfile does:
#   run/html                      website/dist           (/usr/share/nginx/html)
#   run/html/signerapp/app        signerapp/dist         (/usr/share/nginx/html/signerapp/app)
#   run/srv/contact               contact PHP + surveys.json  (/srv/contact)
#   run/srv/signerapp-api         API PHP + net.php + signerapp/endpoints.json (/srv/signerapp-api)
# and adapts website/deploy/nginx.conf with sed, changing only listen ports,
# paths and the FPM ports. The PHP-FPM pools copy the Dockerfile's (ports moved,
# no user switch). Everything generated lives in run/ (gitignored).
#
# Ports: HARNESS_PORT (default 28480) for nginx on 127.0.0.1 and [::1];
# FPM on HARNESS_PORT+1000 (www) and +1001 (signerapp).
# Then: BASE_URL=http://127.0.0.1:28480 node signerapp/test/e2e.mjs
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../.." && pwd)
RUN=$HERE/run
PORT=${HARNESS_PORT:-28480}
FPM_WWW=$((PORT + 1000))
FPM_API=$((PORT + 1001))
NGINX=${NGINX:-$(command -v nginx)}
PHPFPM=${PHPFPM:-$(command -v php-fpm || echo /opt/homebrew/sbin/php-fpm)}
NGINX_ETC=${NGINX_ETC:-$(dirname "$(nginx -V 2>&1 | sed -n 's/.*--conf-path=\([^ ]*\).*/\1/p')")}

running() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }

stop() {
  for p in "$RUN/nginx.pid" "$RUN/fpm.pid"; do
    if running "$p"; then pid=$(cat "$p"); kill "$pid"; echo "stopped $(basename "$p" .pid) ($pid)"; fi
  done
  sleep 1
}

status() {
  for p in "$RUN/nginx.pid" "$RUN/fpm.pid"; do
    if running "$p"; then echo "$(basename "$p" .pid): running ($(cat "$p"))"; else echo "$(basename "$p" .pid): stopped"; fi
  done
}

assemble() {
  rm -rf "$RUN/html" "$RUN/srv" "$RUN/tmp"
  mkdir -p "$RUN/html/signerapp/app" "$RUN/srv/contact" "$RUN/srv/signerapp-api" \
           "$RUN/tmp/php" "$RUN/tmp/cb" "$RUN/tmp/fc" "$RUN/tmp/px" "$RUN/tmp/uw" "$RUN/tmp/sc"
  cp -R "$ROOT/website/dist/." "$RUN/html/"
  cp -R "$ROOT/signerapp/dist/." "$RUN/html/signerapp/app/"
  W=$ROOT/website
  cp "$W/contact/contact-handler.php" "$W/contact/net.php" "$W/contact/survey-handler.php" "$W/contact/mail.php" "$W/content/surveys.json" "$RUN/srv/contact/"
  cp "$W"/signerapp-api/*.php "$W/contact/net.php" "$ROOT/signerapp/endpoints.json" "$RUN/srv/signerapp-api/"

  # The repo's server config: only ports, paths and FPM addresses change.
  sed -e "s/listen 80 default_server;/listen 127.0.0.1:$PORT default_server;/" \
      -e "s/listen 80;/listen 127.0.0.1:$PORT;/" \
      -e "s/listen \[::\]:80 default_server;/listen [::1]:$PORT default_server;/" \
      -e "s/listen \[::\]:80;/listen [::1]:$PORT;/" \
      -e "s#root /usr/share/nginx/html;#root $RUN/html;#" \
      -e "s#include fastcgi_params;#include $NGINX_ETC/fastcgi_params;#" \
      -e "s#/srv/#$RUN/srv/#g" \
      -e "s/127.0.0.1:9000/127.0.0.1:$FPM_WWW/" -e "s/127.0.0.1:9001/127.0.0.1:$FPM_API/" \
      "$ROOT/website/deploy/nginx.conf" > "$RUN/site.conf"
  # Fail if the sed missed something the image relies on.
  if grep -nE 'listen (\[::\]:)?80|/usr/share/nginx|127\.0\.0\.1:900[01]| /srv/' "$RUN/site.conf"; then
    echo "harness: nginx.conf has a line the adaptation does not cover" >&2; exit 1
  fi

  # The http{} block of nginx:alpine's /etc/nginx/nginx.conf, with local paths.
  cat > "$RUN/nginx.conf" <<EOC
worker_processes 1;
pid $RUN/nginx.pid;
error_log $RUN/error.log;
events { worker_connections 256; }
http {
  include $NGINX_ETC/mime.types;
  default_type application/octet-stream;
  sendfile on;
  keepalive_timeout 65;
  access_log $RUN/access.log;
  client_body_temp_path $RUN/tmp/cb; fastcgi_temp_path $RUN/tmp/fc; proxy_temp_path $RUN/tmp/px;
  uwsgi_temp_path $RUN/tmp/uw; scgi_temp_path $RUN/tmp/sc;
  include $RUN/site.conf;
}
EOC

  # PHP-FPM pools and php.ini as written by website/Dockerfile.
  MAX_API=$(grep -o "pm.max_children = [0-9]*" "$ROOT/website/Dockerfile" | tail -1 | grep -o '[0-9]*$')
  cat > "$RUN/fpm.conf" <<EOC
[global]
pid = $RUN/fpm.pid
error_log = $RUN/fpm.log
daemonize = yes
[www]
listen = 127.0.0.1:$FPM_WWW
clear_env = no
catch_workers_output = yes
decorate_workers_output = no
pm = ondemand
pm.max_children = 5
[signerapp]
listen = 127.0.0.1:$FPM_API
clear_env = yes
env[TRUSTED_PROXIES] = \$TRUSTED_PROXIES
env[TMPDIR] = $RUN/tmp/php
catch_workers_output = yes
decorate_workers_output = no
pm = ondemand
pm.max_children = $MAX_API
request_terminate_timeout = 60s
EOC
  printf '%s\n' 'display_errors = Off' 'log_errors = On' "error_log = $RUN/php.log" 'expose_php = Off' \
    'file_uploads = Off' 'post_max_size = 320K' "sys_temp_dir = $RUN/tmp/php" > "$RUN/php.ini"
}

start() {
  if running "$RUN/nginx.pid" || running "$RUN/fpm.pid"; then echo "harness already running; stop it first" >&2; exit 1; fi
  for p in $PORT $FPM_WWW $FPM_API; do
    if lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $p is in use; set HARNESS_PORT" >&2; exit 1; fi
  done
  if [ "${1:-}" != "--no-build" ]; then
    (cd "$ROOT" && node website/build.mjs)
    (cd "$ROOT/signerapp" && npm run build)
  fi
  mkdir -p "$RUN"
  assemble
  "$NGINX" -t -c "$RUN/nginx.conf" -p "$RUN" 2>&1 | grep -v '^$' || true
  "$PHPFPM" -y "$RUN/fpm.conf" -c "$RUN/php.ini"
  "$NGINX" -c "$RUN/nginx.conf" -p "$RUN"
  sleep 1
  status
  echo "BASE_URL=http://127.0.0.1:$PORT"
}

case "${1:-}" in
  start) shift; start "$@" ;;
  stop) stop ;;
  status) status ;;
  assemble) assemble ;;
  *) echo "usage: $0 start [--no-build] | stop | status" >&2; exit 2 ;;
esac
