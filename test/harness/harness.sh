#!/bin/sh
# Local stand-in for the SignerApp image (signerapp/Dockerfile) with HARNESS_IMAGE=signerapp, or by
# default for the EMPOWER-X website image (website/Dockerfile), without Docker: Homebrew nginx +
# php-fpm serving the same files from the same config.
#
#   signerapp/test/harness/harness.sh start [--no-build]   build, assemble, start
#   signerapp/test/harness/harness.sh stop                  stop what start started
#   signerapp/test/harness/harness.sh status
#
# HARNESS_IMAGE=signerapp (give it to stop and status too): the SignerApp's own stack
# (docker-compose.signerapp.yml, https://signerapp.zertifier.com), the only image that serves the
# app and its relay. Assembles run-signerapp/ (gitignored) the way signerapp/Dockerfile does:
#   run-signerapp/html                  signerapp/dist        (/usr/share/nginx/html: the app at /)
#   run-signerapp/html/files/policies   CONTEXT/empowerx-machine-readable/policies   (…/html/files/policies)
#   run-signerapp/srv/contact           gas-request.php, mail.php, net.php   (/srv/contact)
#   run-signerapp/srv/signerapp-api     API PHP + JSON + config.d/ + net.php + signerapp/endpoints.json (/srv/signerapp-api)
#   run-signerapp/srv/signerapp-config  override.json, only with HARNESS_CONTRACTS or HARNESS_ANVIL=1 (/srv/signerapp-config)
# adapts signerapp/deploy/nginx.conf with sed (only listen ports, paths and the FPM ports change),
# and takes both PHP-FPM pools from signerapp/Dockerfile's printf lines (ports moved, no user
# switch). start builds only the app (skip with --no-build). Any Host reaches the app (/ is the
# app); Host www.<x> gets the redirect to https://<x>.
# Then: HARNESS_IMAGE=signerapp BASE_URL=http://127.0.0.1:28480 node signerapp/test/smoke.mjs
#
# Without HARNESS_IMAGE (the website image, empower-x.io, which no longer serves the SignerApp:
# its /signerapp* addresses redirect to https://signerapp.zertifier.com/ and /signerapp/api/* is a
# 404): start runs `node website/build.mjs` (skip with --no-build), then assembles run/ the way
# website/Dockerfile does:
#   run/html                      website/dist           (/usr/share/nginx/html)
#   run/srv/contact               contact and survey PHP + surveys.json  (/srv/contact)
# adapts website/deploy/nginx.conf with the same sed, and runs its one PHP-FPM pool ([www]).
# Then: BASE_URL=http://127.0.0.1:28480 node signerapp/test/smoke.mjs
#
# Ports: HARNESS_PORT (default 28480) for nginx on 127.0.0.1 and [::1];
# FPM on HARNESS_PORT+1000 (www) and, in the signerapp mode, +1001 (signerapp); anvil on
# HARNESS_PORT+2000. Both modes use the same ports: they cannot run side by side on one HARNESS_PORT.
#
# Local chain (docs/RESTORE-SPEC.md §4.8, §4.9; needs Foundry, human step H0; signerapp mode only):
#   HARNESS_ANVIL=1   starts `anvil --chain-id 100` on HARNESS_PORT+2000, deploys the contracts with
#                     signerapp/contracts/script/DeployLocal.s.sol (anvil's unlocked first account, no
#                     key in this script), which writes the addresses to $DEPLOY_OUT as
#                     {"contracts": {...}, "deployBlock": n}; points the chain-100 upstream at anvil
#                     (run-signerapp/srv/signerapp-api/config.d/zz-harness.json) and sets
#                     SIGNERAPP_TEST_PRIVATE_UPSTREAMS=1 in the signerapp pool (the only place it is
#                     ever set: the relay may then reach loopback addresses).
#   HARNESS_CONTRACTS=<file>   {"contracts": {...}, "deployBlock": n} written into override.json as chain 100
#                     (only the keys the file has: no "contracts" leaves the configured addresses alone).
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../.." && pwd)
IMAGE=${HARNESS_IMAGE:-website}
case "$IMAGE" in
  website) RUN=$HERE/run ;;
  signerapp) RUN=$HERE/run-signerapp ;;
  *) echo "harness: HARNESS_IMAGE must be website or signerapp" >&2; exit 2 ;;
esac
PORT=${HARNESS_PORT:-28480}
FPM_WWW=$((PORT + 1000))
FPM_API=$((PORT + 1001))
NGINX=${NGINX:-$(command -v nginx)}
PHPFPM=${PHPFPM:-$(command -v php-fpm || echo /opt/homebrew/sbin/php-fpm)}
NGINX_ETC=${NGINX_ETC:-$(dirname "$(nginx -V 2>&1 | sed -n 's/.*--conf-path=\([^ ]*\).*/\1/p')")}

ANVIL_PORT=$((PORT + 2000))

running() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }

stop() {
  for p in "$RUN/nginx.pid" "$RUN/fpm.pid" "$RUN/anvil.pid"; do
    if running "$p"; then pid=$(cat "$p"); kill "$pid"; echo "stopped $(basename "$p" .pid) ($pid)"; fi
  done
  sleep 1
}

status() {
  for p in "$RUN/nginx.pid" "$RUN/fpm.pid" "$RUN/anvil.pid"; do
    [ "$p" = "$RUN/anvil.pid" ] && [ ! -f "$p" ] && continue
    if running "$p"; then echo "$(basename "$p" .pid): running ($(cat "$p"))"; else echo "$(basename "$p" .pid): stopped"; fi
  done
}

assemble() {
  if [ "$IMAGE" = signerapp ]; then assemble_signerapp; return; fi
  rm -rf "$RUN/html" "$RUN/srv" "$RUN/tmp"
  mkdir -p "$RUN/html" "$RUN/srv/contact" \
           "$RUN/tmp/php" "$RUN/tmp/cb" "$RUN/tmp/fc" "$RUN/tmp/px" "$RUN/tmp/uw" "$RUN/tmp/sc"
  cp -R "$ROOT/website/dist/." "$RUN/html/"
  W=$ROOT/website
  cp "$W/contact/contact-handler.php" "$W/contact/net.php" "$W/contact/survey-handler.php" "$W/contact/mail.php" "$W/content/surveys.json" "$RUN/srv/contact/"

  write_nginx_conf "$ROOT/website/deploy/nginx.conf"

  # The one PHP-FPM pool website/Dockerfile writes (contact form and surveys).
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
EOC
  write_php_ini
}

# The repo's server config ($1): only ports, paths and FPM addresses change.
write_nginx_conf() {
  sed -e "s/listen 80 default_server;/listen 127.0.0.1:$PORT default_server;/" \
      -e "s/listen 80;/listen 127.0.0.1:$PORT;/" \
      -e "s/listen \[::\]:80 default_server;/listen [::1]:$PORT default_server;/" \
      -e "s/listen \[::\]:80;/listen [::1]:$PORT;/" \
      -e "s#root /usr/share/nginx/html;#root $RUN/html;#" \
      -e "s#include fastcgi_params;#include $NGINX_ETC/fastcgi_params;#" \
      -e "s#/srv/#$RUN/srv/#g" \
      -e "s/127.0.0.1:9000/127.0.0.1:$FPM_WWW/" -e "s/127.0.0.1:9001/127.0.0.1:$FPM_API/" \
      "$1" > "$RUN/site.conf"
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
}

# php.ini as written by both Dockerfiles (signerapp-stack.test.mjs keeps their lines equal).
write_php_ini() {
  printf '%s\n' 'display_errors = Off' 'log_errors = On' "error_log = $RUN/php.log" 'expose_php = Off' \
    'file_uploads = Off' 'post_max_size = 320K' "sys_temp_dir = $RUN/tmp/php" > "$RUN/php.ini"
}

# The SignerApp image (signerapp/Dockerfile): the app at the web root, the relay and gas-request,
# no website.
assemble_signerapp() {
  rm -rf "$RUN/html" "$RUN/srv" "$RUN/tmp"
  mkdir -p "$RUN/html" "$RUN/srv/contact" "$RUN/srv/signerapp-api" "$RUN/srv/signerapp-config" \
           "$RUN/tmp/php" "$RUN/tmp/cb" "$RUN/tmp/fc" "$RUN/tmp/px" "$RUN/tmp/uw" "$RUN/tmp/sc"
  cp -R "$ROOT/signerapp/dist/." "$RUN/html/"
  mkdir -p "$RUN/html/files"
  cp -R "$ROOT/CONTEXT/empowerx-machine-readable/policies" "$RUN/html/files/policies"
  W=$ROOT/website
  cp "$W/contact/gas-request.php" "$W/contact/mail.php" "$W/contact/net.php" "$RUN/srv/contact/"
  cp "$W"/signerapp-api/*.php "$W"/signerapp-api/*.json "$W/contact/net.php" "$ROOT/signerapp/endpoints.json" "$RUN/srv/signerapp-api/"
  cp -R "$W/signerapp-api/config.d" "$RUN/srv/signerapp-api/config.d"
  write_chain_config
  write_nginx_conf "$ROOT/signerapp/deploy/nginx.conf"

  # Both pools exactly as signerapp/Dockerfile's printf writes them (from '[www]' to the line that
  # redirects into php-fpm.d), without the user switch and with the harness ports; then this
  # harness's own lines, which land in the last pool, [signerapp].
  D=$ROOT/signerapp/Dockerfile
  POOLS=$(awk -v q="'" '
    index($0, "> /etc/php83/php-fpm.d/") { on = 0 }
    $0 == "    " q "[www]" q " \\" { on = 1 }
    on { s = $0; sub("^    " q, "", s); sub(q " \\\\$", "", s); print s }
  ' "$D" | grep -vE '^(user|group) = ' \
    | sed -e "s/^listen = 127.0.0.1:9000$/listen = 127.0.0.1:$FPM_WWW/" -e "s/^listen = 127.0.0.1:9001$/listen = 127.0.0.1:$FPM_API/")
  if [ "$(printf '%s\n' "$POOLS" | grep -E '^\[' | tr '\n' ' ')" != "[www] [signerapp] " ] \
     || printf '%s\n' "$POOLS" | grep -q '127\.0\.0\.1:900[01]'; then
    echo "harness: could not read the [www] and [signerapp] pools from $D" >&2; exit 1
  fi
  TEST_ENV=""
  if [ "${HARNESS_ANVIL:-}" = "1" ]; then TEST_ENV="env[SIGNERAPP_TEST_PRIVATE_UPSTREAMS] = 1"; fi
  {
    printf '%s\n' '[global]' "pid = $RUN/fpm.pid" "error_log = $RUN/fpm.log" 'daemonize = yes'
    printf '%s\n' "$POOLS"
    printf '%s\n' "env[TMPDIR] = $RUN/tmp/php" "$TEST_ENV"
  } > "$RUN/fpm.conf"
  write_php_ini
}

# override.json from HARNESS_CONTRACTS (or the anvil deployment), and the anvil upstream.
write_chain_config() {
  contracts=${HARNESS_CONTRACTS:-}
  if [ -z "$contracts" ] && [ "${HARNESS_ANVIL:-}" = "1" ]; then contracts=$RUN/anvil/contracts.json; fi
  if [ -n "$contracts" ]; then
    [ -f "$contracts" ] || { echo "harness: $contracts not found" >&2; exit 1; }
    node -e '
      const fs = require("fs");
      const d = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      const chain = {};
      if (d.contracts && typeof d.contracts === "object" && Object.keys(d.contracts).length) chain.contracts = d.contracts;
      if ("deployBlock" in d) chain.deployBlock = d.deployBlock;
      fs.writeFileSync(process.argv[2], JSON.stringify({ chains: { "100": chain } }, null, 2));
    ' "$contracts" "$RUN/srv/signerapp-config/override.json"
  fi
  if [ "${HARNESS_ANVIL:-}" = "1" ]; then
    printf '{"_comment":"harness only","private":{"rpcUpstreams":{"100":["http://127.0.0.1:%s"]}}}\n' "$ANVIL_PORT" \
      > "$RUN/srv/signerapp-api/config.d/zz-harness.json"
  fi
}

# anvil on ANVIL_PORT with chain id 100, and the contracts of DeployLocal.s.sol.
start_anvil() {
  ANVIL=${ANVIL:-$(command -v anvil || true)}
  FORGE=${FORGE:-$(command -v forge || true)}
  if [ -z "$ANVIL" ] || [ -z "$FORGE" ]; then
    echo "harness: HARNESS_ANVIL=1 needs anvil and forge (Foundry, human step H0)" >&2; exit 1
  fi
  mkdir -p "$RUN/anvil"
  "$ANVIL" --chain-id 100 --port "$ANVIL_PORT" --silent > "$RUN/anvil/anvil.log" 2>&1 &
  echo $! > "$RUN/anvil.pid"
  sleep 2
  sender=$(curl -s -X POST -H 'Content-Type: application/json' \
    --data '{"jsonrpc":"2.0","id":1,"method":"eth_accounts","params":[]}' "http://127.0.0.1:$ANVIL_PORT" \
    | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).result[0]))')
  (cd "$ROOT/signerapp/contracts" && DEPLOY_OUT="$RUN/anvil/contracts.json" "$FORGE" script script/DeployLocal.s.sol \
    --rpc-url "http://127.0.0.1:$ANVIL_PORT" --broadcast --unlocked --sender "$sender")
}

start() {
  if running "$RUN/nginx.pid" || running "$RUN/fpm.pid"; then echo "harness already running; stop it first" >&2; exit 1; fi
  if [ "$IMAGE" = website ] && { [ "${HARNESS_ANVIL:-}" = "1" ] || [ -n "${HARNESS_CONTRACTS:-}" ]; }; then
    echo "harness: HARNESS_ANVIL and HARNESS_CONTRACTS need HARNESS_IMAGE=signerapp (the website image has no SignerApp relay)" >&2; exit 2
  fi
  ports="$PORT $FPM_WWW"
  if [ "$IMAGE" = signerapp ]; then ports="$ports $FPM_API"; fi
  if [ "${HARNESS_ANVIL:-}" = "1" ]; then ports="$ports $ANVIL_PORT"; fi
  for p in $ports; do
    if lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $p is in use; set HARNESS_PORT" >&2; exit 1; fi
  done
  if [ "${1:-}" != "--no-build" ]; then
    if [ "$IMAGE" = website ]; then (cd "$ROOT" && node website/build.mjs)
    else (cd "$ROOT/signerapp" && npm run build); fi
  fi
  mkdir -p "$RUN"
  if [ "${HARNESS_ANVIL:-}" = "1" ]; then start_anvil; fi
  assemble
  "$NGINX" -t -c "$RUN/nginx.conf" -p "$RUN" 2>&1 | grep -v '^$' || true
  "$PHPFPM" -y "$RUN/fpm.conf" -c "$RUN/php.ini"
  "$NGINX" -c "$RUN/nginx.conf" -p "$RUN"
  sleep 1
  status
  echo "BASE_URL=http://127.0.0.1:$PORT  (image: $IMAGE)"
}

case "${1:-}" in
  start) shift; start "$@" ;;
  stop) stop ;;
  status) status ;;
  assemble) assemble ;;
  *) echo "usage: $0 start [--no-build] | stop | status" >&2; exit 2 ;;
esac
