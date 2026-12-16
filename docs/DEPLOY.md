# Deploying the SignerApp as a site of its own

The SignerApp gets a Portainer stack of its own, **`signerapp`**, with its own domain (for example
**https://signerapp.io**, not registered yet: choose and register it first). It is an independent
site, like the `empower-x-web` stack (empower-x.io) and the other sites on the server: its own
container, its own names, its own certificate. Nothing of the other stacks changes.

| File | Purpose |
|---|---|
| `../../docker-compose.signerapp.yml` | The Portainer stack `signerapp` (one service, no published port) |
| `../Dockerfile` | Two stages: Node builds the app exactly as `website/Dockerfile` does, then nginx + PHP-FPM serve it. Build context is the repo root |
| `../deploy/nginx.conf` | Container config: `/` and the old `/signerapp` addresses redirect to the app, the app at `/signerapp/app/`, every `/signerapp/api/*` route, the EMPOWER-X policy files the app uses, `/healthz`, and `www.<domain>` → `https://<domain>`; anything else is a 404 |

The empower-x-web image keeps its own copy of the SignerApp (`website/Dockerfile`,
`website/deploy/nginx.conf`) at https://empower-x.io/signerapp/app/ for now (see "Later" below).
Until that copy goes, `test/signerapp-stack.test.mjs` keeps the two identical (pools, PHP settings
and extensions, the files under `/srv`, every API location, the app location, zones and maps), and
the `contract`, `php-extensions`, `f3c-uploader`, `intb-review3` and `compliance_test.php` checks run
on both images.

## How requests reach it

The shared nginx-proxy (with acme-companion) on the external `docker_default` network routes by
host name, as for the other stacks. The container announces:

- `VIRTUAL_HOST` and `LETSENCRYPT_HOST`: both from `SIGNERAPP_HOSTS`, for example
  `signerapp.io,www.signerapp.io` (required: the stack refuses to deploy without it);
- `LETSENCRYPT_EMAIL` (optional, as in empower-x-web);
- `VIRTUAL_PORT=80`.

nginx-proxy terminates https and passes every request for those names to the container over plain
HTTP, with the visitor's `Host`. The container then answers:

- `https://<domain>/` → 301 to `/signerapp/app/` (relative, so it stays on https and on the domain);
- `/signerapp`, `/signerapp/`, `/signerapp.html`, `/signerapp/app` → 301 to `/signerapp/app/`;
- `/signerapp/app/…` the app, `/signerapp/api/…` its PHP relay;
- `www.<domain>/…` → 301 to `https://<domain>/…` (path and query kept; the domain is taken from the
  `Host`, so no domain is written in the config);
- `/policies/open`, `/policies/participants`, `/policies/restricted`, `/policies/compute-to-data`
  and `/files/policies/…`: the EMPOWER-X ODRL policy files (see "Files from the EMPOWER-X website"
  below);
- `/healthz` for the container's own HEALTHCHECK (any `Host`). The HEALTHCHECK then also asks
  `/signerapp/api/config`, so a stopped PHP-FPM shows the container as unhealthy;
- anything else: 404.

PHP-FPM runs two pools, as in the website image: `[signerapp]` on 9001 (line for line the
website's: 8 workers, 90 s backstop, 1M bodies, only `TRUSTED_PROXIES` and `UPLOADER_API_KEY`)
and `[www]` on 9000 for `/signerapp/api/gas-request` alone. That one clears its environment and
gets only what `gas-request.php` and `mail.php` read (`SMTP_*`, `GAS_REQUEST_TO`,
`GAS_REQUEST_FROM`, `CONTACT_FROM`, `TRUSTED_PROXIES`), so here the uploader key reaches no pool
but `[signerapp]`.

## Steps

1. **Register the domain** (for example `signerapp.io`).
2. **DNS**: two A records pointing to the server, **2.57.128.182** (the one that runs the
   empower-x-web stack): the domain itself (`@`) and `www`. Wait until both resolve
   (`dig +short signerapp.io`, `dig +short www.signerapp.io`): acme-companion can only get the
   certificate once they do.
3. **Portainer → Stacks → Add stack** → name **`signerapp`** → **Repository**:
   repository `https://github.com/zertifier/empower-x-web`, reference `refs/heads/main`, compose path
   **`docker-compose.signerapp.yml`**, with Portainer's GitHub credentials (as empower-x-web).
4. **Environment variables** of the stack:
   - `SIGNERAPP_HOSTS` = the domain and its www, comma-separated, no spaces, e.g.
     `signerapp.io,www.signerapp.io` (required);
   - `LETSENCRYPT_EMAIL`, the same as empower-x-web's if it sets one;
   - copied from Stacks → empower-x-web → Environment variables: `SMTP_USERNAME` and
     `SMTP_PASSWORD` (required: the gas request form mails through the same account);
     `UPLOADER_API_KEY` if set there (the "Publish to zertifier.com" button); and, only if set
     there, `CONTACT_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_STARTTLS`, `SMTP_TIMEOUT`,
     `TRUSTED_PROXIES`.
     Never copy empower-x-web's `VIRTUAL_HOST`, `LETSENCRYPT_HOST` or `SITE_URL`.
   - new in this stack (empower-x-web's `docker-compose.yml` never passes them to its container):
     `GAS_REQUEST_TO`, the address gas requests are mailed to, and optionally `GAS_REQUEST_FROM`
     (empty = `CONTACT_FROM`). Set them only when the gas request form is switched on
     (`features.gasRequest`); while `GAS_REQUEST_TO` is empty the form answers 503.
   Values live only in the stack, never in the repository or the image.
5. **Deploy the stack.** nginx-proxy picks the container up and acme-companion requests the
   certificate for both names (a minute or two).
6. **The proxy timeout** (next section).
7. **Verify** (below).

Redeploying the stack (pull latest changes and redeploy) rebuilds from the latest `main`.

## The proxy timeout (vhost.d)

nginx-proxy waits 60 s for an answer by default (`proxy_read_timeout`), but
`POST /signerapp/api/compliance` may take up to 85 s inside the container: compliance.php's curl
gives up at 80 s, the container's nginx at 85 s, PHP-FPM at 90 s, the page at 95 s. Without a
longer proxy timeout a slow Compliance Dispatcher answer would end as the proxy's 504 at 60 s.

nginx-proxy includes a per-host file from its `/etc/nginx/vhost.d` volume in that host's location:
`<domain>_location`. For `signerapp.io` that is

```
/etc/nginx/vhost.d/signerapp.io_location
```

with exactly:

```nginx
proxy_read_timeout 90s;
proxy_send_timeout 90s;
```

Write it into the proxy's vhost.d volume, for example
`docker exec <nginx-proxy> sh -c 'printf "%s\n" "proxy_read_timeout 90s;" "proxy_send_timeout 90s;" > /etc/nginx/vhost.d/signerapp.io_location'`
(`docker ps --format '{{.Names}}  {{.Image}}' | grep -i proxy` finds the container). nginx-proxy
picks it up the next time it regenerates its config: redeploy the stack, or restart the proxy. The
file is used instead of `default_location` for this host: if a `default_location` exists on the
proxy, copy its lines into this file too. `www.<domain>` only redirects and needs no file.

## Verify it live

```sh
curl -sI https://signerapp.io/                 # 301, Location: /signerapp/app/
curl -sI https://www.signerapp.io/x            # 301, Location: https://signerapp.io/x
curl -sI https://signerapp.io/signerapp/app/   # 200, the app's CSP (frame-ancestors 'none')
curl -s  https://signerapp.io/signerapp/api/config   # JSON, Cache-Control: max-age=60
docker exec <nginx-proxy> nginx -T | grep -n 'proxy_read_timeout 90s'   # the vhost.d file is included
```

Then, from `signerapp/`: `SMOKE_IMAGE=signerapp BASE_URL=https://signerapp.io node test/smoke.mjs`
(for a non-loopback target the PHP rate-limit checks are skipped, and the www redirect is checked at
`https://www.signerapp.io/…` instead of with made-up `Host` headers, which only the container itself
answers), and open the app in a browser and sign in once.

Locally, without Docker (from `signerapp/`):

```sh
HARNESS_IMAGE=signerapp npm run harness -- start                  # assembles test/harness/run-signerapp/
HARNESS_IMAGE=signerapp BASE_URL=http://127.0.0.1:28480 npm run test:smoke
HARNESS_IMAGE=signerapp npm run harness -- stop
```

With Docker: `docker build -f signerapp/Dockerfile -t empowerx-signerapp .` from the repo root,
`docker run --rm -p 8090:80 empowerx-signerapp` (SMTP is only needed for a gas request), then
`SMOKE_IMAGE=signerapp BASE_URL=http://127.0.0.1:8090 node test/smoke.mjs`.

## Users who already use https://empower-x.io/signerapp/app/

Browsers keep passkeys and everything the app saves in the browser per web address. On the new
domain the app starts empty for everyone, so tell users before they switch:

- **Passkey session** and **TPM 2.0 device passkey** logins: a passkey belongs to the site it was
  created on, and the wallet it opens is kept only in that browser for that site. On the new domain
  the old passkey is not offered; a new passkey there opens a new, empty wallet with a different
  address. To keep the same wallet: log in on empower-x.io with the passkey, press **Backup** in the
  header (it downloads a keystore file protected by a password you choose), then on the new domain
  use the **Keystore backup file** login with that file and password.
- **Keystore backup file** logins: nothing to do; open the same file on the new domain.
- **MetaMask wallet** and **Trezor hardware wallet** (through MetaMask) logins: the wallet lives in
  the extension, not on the site; log in on the new domain (MetaMask asks once to connect it).
- **Signing keys** (the Keys page): a key saved with **Save Encrypted** to the smart contract is
  recovered on the new domain by logging in with the same wallet (**Recover from smart contract**).
  A key kept only in the browser tab must be saved first: **Save Encrypted** → **Save to hard drive
  (.vault.json)** on empower-x.io, then **Load from hard drive** on the new domain after logging in
  with the same wallet.
- Settings such as the theme are per site too and start at their defaults.

## Files from the EMPOWER-X website

A few parts of the app fetch or link files of the empower-x.io website, same-origin:

- the Data Provider page links `/policies/open`, `/policies/participants`, `/policies/restricted`,
  `/policies/compute-to-data` and `/files/policies/policy-mapping.json`;
- the Service Offering designer (SOON) loads its ODRL templates from `/policies/<name>`;
- the Data Space adhesion fetches the Participation Agreement from `/agreements/…` and checks its
  hash.

This image serves the policy files itself, at the same paths and with the same headers as
empower-x.io (`CONTEXT/empowerx-machine-readable/policies`, the directory the website build copies
to `files/`), so the first two work on the new domain. The agreements are not served here: Data
Spaces are marked SOON, and on the new domain the adhesion would refuse to sign with "agreement
unavailable". Before Data Spaces leave SOON, decide whether this image serves a copy of
`website/content/agreements` or the app points at empower-x.io for it.

## Later (not done now)

Once the new domain is live and verified, the owner decides whether
https://empower-x.io/signerapp/ should redirect to the new domain and the SignerApp's copy leave the
empower-x-web image:

1. In `website/deploy/nginx.conf`: replace the `/signerapp/api/*` locations, the app location and
   the `/signerapp*` redirects with one redirect to `https://<domain>/signerapp/app/`; drop the zones
   and the `$empx_cache` API entries. In `website/Dockerfile`: drop the `signer` stage, the
   `[signerapp]` pool, `/srv/signerapp-api`, `gas-request.php` and the `COPY --from=signer` line.
   `UPLOADER_API_KEY` leaves `docker-compose.yml` and the empower-x-web stack.
2. Make the tests that check both images check `signerapp/` only, and drop the "identical to the
   website" checks of `test/signerapp-stack.test.mjs`; the harness's website mode then serves the
   website alone.
3. Users still on empower-x.io need the steps above first (a redirect does not move their keys).
