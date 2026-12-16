# SignerApp image: the app (static Vite build at the root, /) and its PHP relay (/signerapp/api/*),
# plus the EMPOWER-X ODRL policy files the app links and fetches; nothing of the website. Build from
# the project root (the folder that holds signerapp/ and website/), as docker-compose.signerapp.yml
# does:
#   docker build -f signerapp/Dockerfile -t empowerx-signerapp .
# It is the whole site of the SignerApp's own domain, https://signerapp.zertifier.com
# (docker-compose.signerapp.yml, SIGNERAPP_HOSTS): nginx-proxy sends every request for that domain
# here. It is the only image that serves the SignerApp: website/Dockerfile (empower-x.io) no longer
# carries a copy, and its /signerapp* addresses redirect here. The relay's PHP sources stay in
# website/signerapp-api/ (and gas-request.php, mail.php, net.php in website/contact/), copied below.

# SignerApp (signerapp/): a static Vite build served at / (the base set in vite.config.js).
# `npm run build` also runs scripts/check-dist.mjs, which fails the image if the bundle would load
# third-party code or brings back a removed feature. The lockfile carries the linux-x64-musl builds
# of rolldown and lightningcss, so no install script is needed.
FROM node:22-alpine AS signer
WORKDIR /src/signerapp
COPY signerapp/package.json signerapp/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY signerapp/ ./
# check-dist bans every URL and e-mail of the server configuration from the
# bundle (they are reached through the relay only), so it needs the same files
# here as in a local build (../website/signerapp-api/ from signerapp/).
COPY website/signerapp-api/server-config.json /src/website/signerapp-api/
COPY website/signerapp-api/config.d /src/website/signerapp-api/config.d
RUN npm run build

# nginx stable on a supported Alpine (1.30 = Alpine 3.24, which ships the php83-* packages below),
# the same base as website/Dockerfile. The container fetches documents from hosts the visitor names
# (resolve.php), so its libcurl and OpenSSL must get fixes: `apk upgrade` pulls the current Alpine
# packages at every build, and a new nginx stable line (1.32, ...) should replace this tag (here
# and in website/Dockerfile) when it comes out.
FROM nginx:1.30-alpine
# PHP-FPM runs next to nginx (nginx's entrypoint starts it first), in two pools:
# - [signerapp] on 127.0.0.1:9001: the relays of
#   /signerapp/api/*. They can wait up to 80 s on a Compliance Dispatcher or Clearing House
#   (compliance.php; the others 50 s at most); request_terminate_timeout (90 s, wall clock) is a
#   backstop above the longest relay: nginx gives up on compliance at 85 s and on every other route
#   earlier, so it only ever ends a stuck worker. 8 workers; nginx lets one visitor use at most 4
#   of them (2 for notaries and Clearing Houses), and all visitors together 6 (3). It sees only
#   TRUSTED_PROXIES and UPLOADER_API_KEY (publish-uploader.php: the key of Zertifier's uploader;
#   empty = that route is off), never the SMTP password; post_max_size 1M for publish and
#   publish-uploader (nginx caps every other route lower).
# - [www] on 127.0.0.1:9000: /signerapp/api/gas-request only (website/contact/gas-request.php,
#   which mails through mail.php). It keeps the name of Alpine's default pool (php-fpm.d/www.conf,
#   also on 9000) so that these lines replace that pool's settings instead of adding a second pool
#   on the same port. Unlike the website image's contact pool it clears the environment and gets
#   only what gas-request.php and mail.php read (SMTP_*, GAS_REQUEST_TO, GAS_REQUEST_FROM,
#   CONTACT_FROM, TRUSTED_PROXIES), so UPLOADER_API_KEY reaches no pool but [signerapp] here.
#   5 workers, of which nginx lets gas requests hold at most 2 (1 per visitor).
# An optional read-only volume at /srv/signerapp-config may hold override.json (contract
# addresses, deploy block, features; see lib-config.php).
# Alpine's php83 has only the core extensions built in: every other one the PHP code calls must be
# installed here (ctype_xdigit checks call data in rpc.php and lib-rlp.php; without php83-ctype every
# contract read and gas estimate answered 500, 2026-12-15). signerapp/test/php-extensions.test.mjs checks it.
RUN apk upgrade --no-cache \
 && apk add --no-cache php83-fpm php83-ctype php83-mbstring php83-openssl php83-curl \
 && printf '%s\n' \
    '[global]' \
    'error_log = /proc/self/fd/2' \
    '[www]' \
    'user = nginx' \
    'group = nginx' \
    'listen = 127.0.0.1:9000' \
    'clear_env = yes' \
    'env[SMTP_HOST] = $SMTP_HOST' \
    'env[SMTP_PORT] = $SMTP_PORT' \
    'env[SMTP_USERNAME] = $SMTP_USERNAME' \
    'env[SMTP_PASSWORD] = $SMTP_PASSWORD' \
    'env[SMTP_STARTTLS] = $SMTP_STARTTLS' \
    'env[SMTP_TIMEOUT] = $SMTP_TIMEOUT' \
    'env[GAS_REQUEST_TO] = $GAS_REQUEST_TO' \
    'env[GAS_REQUEST_FROM] = $GAS_REQUEST_FROM' \
    'env[CONTACT_FROM] = $CONTACT_FROM' \
    'env[TRUSTED_PROXIES] = $TRUSTED_PROXIES' \
    'catch_workers_output = yes' \
    'decorate_workers_output = no' \
    'pm = ondemand' \
    'pm.max_children = 5' \
    '[signerapp]' \
    'user = nginx' \
    'group = nginx' \
    'listen = 127.0.0.1:9001' \
    'clear_env = yes' \
    'env[TRUSTED_PROXIES] = $TRUSTED_PROXIES' \
    'env[UPLOADER_API_KEY] = $UPLOADER_API_KEY' \
    'catch_workers_output = yes' \
    'decorate_workers_output = no' \
    'pm = ondemand' \
    'pm.max_children = 8' \
    'request_terminate_timeout = 90s' \
    'php_admin_value[post_max_size] = 1M' \
    > /etc/php83/php-fpm.d/zz-empowerx.conf \
 && printf '%s\n' \
    'display_errors = Off' \
    'log_errors = On' \
    'error_log = /dev/stderr' \
    'expose_php = Off' \
    'file_uploads = Off' \
    'post_max_size = 320K' \
    > /etc/php83/conf.d/99-empowerx.ini \
 && printf '%s\n' '#!/bin/sh' 'php-fpm83 --daemonize' > /docker-entrypoint.d/40-php-fpm.sh \
 && chmod +x /docker-entrypoint.d/40-php-fpm.sh
COPY signerapp/deploy/nginx.conf /etc/nginx/conf.d/default.conf
# gas-request.php includes mail.php, which includes net.php; nothing else of website/contact/.
COPY website/contact/gas-request.php website/contact/mail.php website/contact/net.php /srv/contact/
COPY website/signerapp-api/*.php website/signerapp-api/*.json website/contact/net.php signerapp/endpoints.json /srv/signerapp-api/
COPY website/signerapp-api/config.d /srv/signerapp-api/config.d
RUN mkdir -p /srv/signerapp-config
# The app's built files are the web root. nginx:alpine's own index.html and 50x.html go first, so
# no file but the app's (and the policy files below) can be served from it.
RUN rm -rf /usr/share/nginx/html/*
COPY --from=signer /src/signerapp/dist /usr/share/nginx/html
# The EMPOWER-X ODRL policy files the app links (Data Provider) and fetches (Service Offering), at
# the paths empower-x.io serves them (the website build copies the same directory to files/).
COPY CONTEXT/empowerx-machine-readable/policies /usr/share/nginx/html/files/policies
EXPOSE 80
# nginx (/healthz), the app's index.html at /, then PHP-FPM through the signerapp pool
# (/signerapp/api/config: no upstream, and a request without Origin or Sec-Fetch headers is
# same-origin for any Host): a missing app or a dead php-fpm makes the container unhealthy, as the
# website image's second request does for its contact pool.
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1/healthz > /dev/null && wget -qO- http://127.0.0.1/ > /dev/null && wget -qO- http://127.0.0.1/signerapp/api/config > /dev/null || exit 1
