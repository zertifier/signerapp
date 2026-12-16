# Deploying the SignerApp as a site of its own

The SignerApp has a Portainer stack of its own, **`signerapp`**, on its own domain:
**https://signerapp.zertifier.com** (live). It is an independent site, like the `empower-x-web`
stack (empower-x.io) and the other sites on the server: its own container, its own names, its own
certificate. It is the only place the SignerApp is served: since 2026-12-16 the empower-x-web image
carries no copy of it, and empower-x.io's old SignerApp addresses redirect here (see "empower-x.io"
below).

The stack is built from this repository, **https://github.com/zertifier/signerapp**, branch `main`.
(Until the repository was split off, the same stack was built from the EMPOWER-X website
repository, `zertifier/empower-x-web`, compose path `docker-compose.signerapp.yml`: see "Moving the
stack to this repository" below.)

| File | Purpose |
|---|---|
| `docker-compose.yml` | The Portainer stack `signerapp` (one service, no published port) |
| `Dockerfile` | Two stages: Node builds the app (Vite base `/`, check-dist), then nginx + PHP-FPM serve it. Build context is the repository root (`.dockerignore` keeps `node_modules`, builds and tests out) |
| `deploy/nginx.conf` | Container config: the app at `/` (its `index.html` and built files), every `/signerapp/api/*` route, the old `/signerapp` and `/signerapp/app/` addresses → `/`, the EMPOWER-X policy files the app uses, `/healthz`, and `www.<domain>` → `https://<domain>`; anything else is a 404 |
| `.env.example` | The stack's environment variables, names only |

The relay's PHP sources are in `server/api/` (and `gas-request.php`, `mail.php`, `net.php` in
`server/contact/`); the `Dockerfile` copies them to `/srv/`. The relay keeps its path,
`/signerapp/api/*`, on the new domain.

## How requests reach it

The shared nginx-proxy (with acme-companion) on the external `docker_default` network routes by
host name, as for the other stacks. The container announces:

- `VIRTUAL_HOST` and `LETSENCRYPT_HOST`: both from `SIGNERAPP_HOSTS`,
  `signerapp.zertifier.com,www.signerapp.zertifier.com` (required: the stack refuses to deploy
  without it);
- `LETSENCRYPT_EMAIL` (optional, as in empower-x-web);
- `VIRTUAL_PORT=80`.

nginx-proxy terminates https and passes every request for those names to the container over plain
HTTP, with the visitor's `Host`. The container then answers:

- `https://signerapp.zertifier.com/` and `/index.html`: the app, with its own headers (CSP with
  `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`,
  WebAuthn allowed for this origin only) and `Cache-Control: no-cache`;
- the app's other built files at their own paths (`/assets/…` with a one-year immutable cache,
  `/zertifier-z.png`, `/favicon.ico`, …), with the same headers;
- `/signerapp/api/…`: its PHP relay;
- `/signerapp`, `/signerapp/`, `/signerapp.html`, `/signerapp/app` and everything under
  `/signerapp/app/` → 301 to `/` (relative, so it stays on https and on the domain; nothing after
  `/signerapp/app/` is kept: the app has no path routes);
- `www.signerapp.zertifier.com/…` → 301 to `https://signerapp.zertifier.com/…` (path and query
  kept; the domain is taken from the `Host`, so no domain is written in the config);
- `/policies/open`, `/policies/participants`, `/policies/restricted`, `/policies/compute-to-data`
  and `/files/policies/…`: the EMPOWER-X ODRL policy files (see "Files from the EMPOWER-X website"
  below);
- `/healthz` for the container's own HEALTHCHECK (any `Host`). The HEALTHCHECK then also asks `/`
  (the app's `index.html`) and `/signerapp/api/config`, so a missing app or a stopped PHP-FPM shows
  the container as unhealthy;
- anything else: 404. The app does not route by path, so there is no fallback to its `index.html`:
  an unknown path, or a missing hashed asset, is a 404.

PHP-FPM runs two pools: `[signerapp]` on 9001 (8 workers, 90 s backstop, 1M bodies, only
`TRUSTED_PROXIES` and `UPLOADER_API_KEY`) and `[www]` on 9000 for `/signerapp/api/gas-request`
alone. That one clears its environment and gets only what `gas-request.php` and `mail.php` read
(`SMTP_*`, `GAS_REQUEST_TO`, `GAS_REQUEST_FROM`, `CONTACT_FROM`, `TRUSTED_PROXIES`), so the
uploader key reaches no pool but `[signerapp]`.

## Steps (done for signerapp.zertifier.com; kept for a rebuild)

1. **DNS**: `signerapp.zertifier.com` is a **CNAME to `zertifier.com`**, in zertifier.com's DNS
   (at cdmon); `zertifier.com` points to the server, **2.57.128.182** (the one that runs the
   empower-x-web stack). `www.signerapp.zertifier.com` must resolve there too: the certificate
   covers both names. Check with `dig +short signerapp.zertifier.com` and
   `dig +short www.signerapp.zertifier.com`: acme-companion can only get the certificate once both
   resolve.
2. **Portainer → Stacks → Add stack** → name **`signerapp`** → **Repository**:
   repository **`https://github.com/zertifier/signerapp`**, reference `refs/heads/main`, compose
   path **`docker-compose.yml`**. The repository is public, so no credentials are needed.
3. **Environment variables** of the stack:
   - `SIGNERAPP_HOSTS` = `signerapp.zertifier.com,www.signerapp.zertifier.com` (required;
     comma-separated, no spaces);
   - `LETSENCRYPT_EMAIL`, the same as empower-x-web's if it sets one;
   - `SMTP_USERNAME` and `SMTP_PASSWORD` (required: the gas request form mails through the same
     account as empower-x-web's contact form) and, only if set there, `CONTACT_FROM`, `SMTP_HOST`,
     `SMTP_PORT`, `SMTP_STARTTLS`, `SMTP_TIMEOUT`, `TRUSTED_PROXIES`, copied from Stacks →
     empower-x-web → Environment variables. Never copy empower-x-web's `VIRTUAL_HOST`,
     `LETSENCRYPT_HOST` or `SITE_URL`.
   - this stack's own: `UPLOADER_API_KEY` (the "Publish to zertifier.com" button; the uploader
     stack's `API_SECRET_KEY`; empty hides the button). It belongs to this stack alone: the
     empower-x-web stack does not pass it to its container, so an old copy in that stack's
     variables is unused and can be deleted there. And `GAS_REQUEST_TO`, the address
     gas requests are mailed to, with optionally `GAS_REQUEST_FROM` (empty = `CONTACT_FROM`): set
     them only when the gas request form is switched on (`features.gasRequest`); while
     `GAS_REQUEST_TO` is empty the form answers 503.
   Values live only in the stack, never in the repository or the image. `.env.example` lists the
   names.
4. **Deploy the stack.** nginx-proxy picks the container up and acme-companion requests the
   certificate for both names (a minute or two).
5. **The proxy timeout** (next section).
6. **Verify** (below).

Redeploying the stack (pull latest changes and redeploy) rebuilds from the latest `main`.

## Moving the stack to this repository

The live stack `signerapp` was created from `zertifier/empower-x-web` with compose path
`docker-compose.signerapp.yml`. That file and the SignerApp's sources leave the website repository,
so the stack must be switched to this repository before (or as soon as) they are removed there:

1. Portainer → Stacks → **signerapp** → **Editor** / Git settings: repository URL
   `https://github.com/zertifier/signerapp`, reference `refs/heads/main`, compose path
   `docker-compose.yml`. Remove the GitHub credentials if the stack used them (this repository is
   public). If this Portainer version cannot change a stack's repository, delete the stack and add
   it again with step 2 above and the same name and variables (copy them first).
2. Keep every environment variable as it is: the names and meanings are the same
   (`SIGNERAPP_HOSTS`, `LETSENCRYPT_EMAIL`, `SMTP_*`, `CONTACT_FROM`, `GAS_REQUEST_*`,
   `TRUSTED_PROXIES`, `UPLOADER_API_KEY`).
3. **Pull and redeploy.** The image is the same: the build context is now this repository's root,
   with the same files at new paths.
4. The proxy's vhost.d file (next section) belongs to the domain, not to the stack: it stays in
   place.
5. Verify (below).

The redirects of empower-x.io's old SignerApp addresses are configured in the empower-x-web
repository, not here.

## The proxy timeout (vhost.d)

nginx-proxy waits 60 s for an answer by default (`proxy_read_timeout`), but
`POST /signerapp/api/compliance` may take up to 85 s inside the container: compliance.php's curl
gives up at 80 s, the container's nginx at 85 s, PHP-FPM at 90 s, the page at 95 s. Without a
longer proxy timeout a slow Compliance Dispatcher answer would end as the proxy's 504 at 60 s.

nginx-proxy includes a per-host file from its `/etc/nginx/vhost.d` volume in that host's location:
`<domain>_location`. For `signerapp.zertifier.com` that is

```
/etc/nginx/vhost.d/signerapp.zertifier.com_location
```

with exactly:

```nginx
proxy_read_timeout 90s;
proxy_send_timeout 90s;
```

Write it into the proxy's vhost.d volume, for example
`docker exec <nginx-proxy> sh -c 'printf "%s\n" "proxy_read_timeout 90s;" "proxy_send_timeout 90s;" > /etc/nginx/vhost.d/signerapp.zertifier.com_location'`
(`docker ps --format '{{.Names}}  {{.Image}}' | grep -i proxy` finds the container). nginx-proxy
picks it up the next time it regenerates its config: redeploy the stack, or restart the proxy. The
file is used instead of `default_location` for this host: if a `default_location` exists on the
proxy, copy its lines into this file too. `www.signerapp.zertifier.com` only redirects and needs no
file.

## Verify it live

```sh
curl -sI https://signerapp.zertifier.com/                 # 200, the app's CSP (frame-ancestors 'none'), no-cache
curl -sI https://signerapp.zertifier.com/signerapp/app/   # 301, Location: /
curl -sI https://www.signerapp.zertifier.com/x            # 301, Location: https://signerapp.zertifier.com/x
curl -sI https://signerapp.zertifier.com/x/y              # 404 (no fallback to the app)
curl -s  https://signerapp.zertifier.com/signerapp/api/config   # JSON, Cache-Control: max-age=60
curl -sI https://empower-x.io/signerapp/app/              # 301, Location: https://signerapp.zertifier.com/
docker exec <nginx-proxy> nginx -T | grep -n 'proxy_read_timeout 90s'   # the vhost.d file is included
```

Then, from a checkout of this repository:
`BASE_URL=https://signerapp.zertifier.com node test/smoke.mjs`
(for a non-loopback target the PHP rate-limit checks are skipped, and the www redirect is checked at
`https://www.signerapp.zertifier.com/…` instead of with made-up `Host` headers, which only the
container itself answers), and open the app in a browser and sign in once.

Locally, without Docker:

```sh
npm run harness -- start                                    # assembles test/harness/run-signerapp/
BASE_URL=http://127.0.0.1:28480 npm run test:smoke
npm run harness -- stop
```

With Docker: `docker build -t signerapp .` from the repository root,
`docker run --rm -p 8090:80 signerapp` (SMTP is only needed for a gas request), then
`BASE_URL=http://127.0.0.1:8090 node test/smoke.mjs`.

## empower-x.io

The EMPOWER-X website (stack `empower-x-web`, built from its own repository) no longer builds or
serves the SignerApp, nor runs its relay:

- `/signerapp`, `/signerapp/`, `/signerapp.html`, `/ca/signerapp`, `/es/signerapp` (and their
  `.html` forms), `/signerapp/app` and everything under `/signerapp/app/` → 301 to
  `https://signerapp.zertifier.com/`;
- `/signerapp/api/…` → 404 `{"error":"not found"}` (the relay is not there any more; nothing to
  redirect, the app calls its own origin);
- the Join page's "Open SignerApp" buttons link `https://signerapp.zertifier.com/`.

Those redirects, and the checks that nothing of the SignerApp is left on empower-x.io, live in the
empower-x-web repository.

## Users who used https://empower-x.io/signerapp/app/

Browsers keep passkeys and everything the app saves in the browser per web address (origin). The
app on `https://signerapp.zertifier.com` cannot read what it saved on `https://empower-x.io`, and
the empower-x.io copy is gone: once the empower-x-web stack runs this version, keys and passkeys
that exist only in a browser on the empower-x.io origin can no longer be opened anywhere. (Until
that stack is redeployed, the old copy still runs there and users can still make the backups
below; the owner can delay that redeploy if users need the time.) On the new domain users restore
from what they have outside that browser:

- **Passkey session** and **TPM 2.0 device passkey** logins: a passkey belongs to the site it was
  created on (WebAuthn relying party `empower-x.io`), and the wallet it opens was kept only in that
  browser for that site. On the new domain the old passkey is not offered; a new passkey there opens
  a new, empty wallet with a different address. The same wallet comes back only from a **keystore
  backup file** made earlier with **Backup** in the header ("Download keystore backup"): on the new
  domain use the **Keystore backup file** login with that file and its password. A passkey wallet
  that was never backed up cannot be recovered, nor anything that only it could open.
- **Keystore backup file** logins: nothing to do; open the same file on the new domain.
- **MetaMask wallet** and **Trezor hardware wallet** (through MetaMask) logins: the wallet lives in
  the extension, not on the site; log in on the new domain (MetaMask asks once to connect it).
- **Signing keys** (the Keys page), after logging in with the same wallet as before:
  - a key saved with **Save Encrypted** to the smart contract comes back with **Recover from smart
    contract** (the login also recovers it by itself);
  - a key saved with **Save Encrypted** → **Save to hard drive (.vault.json)** comes back with
    **Load from hard drive**;
  - a key file kept on disk is loaded again: a `.pem` / `.key` file with **Load .pem / .key file**,
    a passphrase-protected one with **Load Encrypted Key from Disk**;
  - a key that lived only in the empower-x.io browser tab and was never saved is lost: make a new
    one.
- Credential sets already published on a `did:web` domain are read back from that domain
  ("Load published set"); drafts and settings kept only in the old browser (unpublished signed
  JWTs, Service Offering drafts, the theme, the validity and Danube folder preferences) start empty
  on the new domain.

## Files from the EMPOWER-X website

A few parts of the app fetch or link files of the empower-x.io website, same-origin:

- the Data Provider page links `/policies/open`, `/policies/participants`, `/policies/restricted`,
  `/policies/compute-to-data` and `/files/policies/policy-mapping.json`;
- the Service Offering designer (SOON) loads its ODRL templates from `/policies/<name>`;
- the Data Space adhesion fetches the Participation Agreement from `/agreements/…` and checks its
  hash.

This image serves the policy files itself, at the same paths and with the same headers as
empower-x.io (`policies/`, a copy of the website repository's
`CONTEXT/empowerx-machine-readable/policies`: keep the two in step), so the first two work on the
new domain. The agreements are not served here: Data Spaces are marked SOON, and on the new domain
the adhesion would refuse to sign with "agreement unavailable". empower-x.io still serves
`/agreements/`, but the app only fetches it from its own origin. (`agreements/` in this repository
holds the published docx for `scripts/pin-agreements.mjs`, the dev server and the tests; the image
does not copy it.) Before Data Spaces leave SOON, decide whether this image serves that copy
(an adhesion VC then names
`https://signerapp.zertifier.com/agreements/…` as its `gx:agreementUrl`) or the app points at
empower-x.io for it. The same decision is the one open item before `dedicatedOrigin` may name this
origin (H8 in `RESTORE-SPEC.md`, G-ORIGIN in `SECURITY-GATES.md`).
