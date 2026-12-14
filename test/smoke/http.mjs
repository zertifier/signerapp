// HTTP helpers for test/smoke.mjs: plain requests with a chosen visitor address, and "held"
// requests that send their headers and then never their body, so nginx counts them in its
// limit_conn zones (a request counts once its header is read; fastcgi reads the whole body before
// PHP is involved) without any PHP worker, rate-limit slot or upstream request being used.
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';

/**
 * A fresh visitor: an address of the IPv6 documentation prefix with its own /64, sent as
 * X-Forwarded-For. nginx (set_real_ip_from 127.0.0.0/8) and lib.php client_ip() take it as the
 * visitor when the request comes from a loopback peer, as in the harness; behind a real proxy the
 * proxy appends the true address and this one is ignored (the visitor is then the tester).
 */
export function visitor() {
  const b = randomBytes(6).toString('hex');
  return `2001:db8:${b.slice(0, 4)}:${b.slice(4, 8)}:${b.slice(8, 12)}::1`;
}

export function client(base, { timeoutMs = 20000 } = {}) {
  const u = new URL(base);
  /**
   * One request through node:http(s), not fetch(): fetch() replaces a Sec-Fetch-Mode header with its
   * own "cors" and adds Sec-Fetch-Mode to every request, so it cannot send what a navigation or a
   * plain tool sends. Repeated response headers are joined with ", " (as fetch() does), so a doubled
   * header never equals the single expected value.
   */
  function request(path, { method = 'GET', headers = {}, body, from } = {}) {
    return new Promise((resolve, reject) => {
      const h = { ...headers };
      if (from) h['X-Forwarded-For'] = from;
      const data = body === undefined ? undefined : Buffer.from(body);
      if (data) h['Content-Length'] = data.length;
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.request(new URL(base + path), { method, headers: h, agent: false, timeout: timeoutMs }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('error', reject);
        res.on('end', () => {
          const hs = new Headers();
          for (let i = 0; i < res.rawHeaders.length; i += 2) hs.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
          const buf = Buffer.concat(chunks);
          const text = buf.toString('utf8');
          let json;
          try { json = JSON.parse(text); } catch { json = undefined; }
          resolve({ status: res.statusCode, h: hs, body: text, json, buf });
        });
      });
      req.on('timeout', () => req.destroy(new Error(`timeout after ${timeoutMs} ms`)));
      req.on('error', reject); // after a response (e.g. nginx's 413 while the body is still going) this is a no-op
      if (data) req.write(data);
      req.end();
    });
  }

  /**
   * Opens a connection and sends `method path` with a Content-Length but no body. Resolves with
   * {close(), answered} once the header is written; `answered` holds the status line if nginx
   * replied before close() (it must not: a held request waits for its body).
   */
  function hold(path, { method = 'POST', from, length = 32 } = {}) {
    return new Promise((resolve, reject) => {
      const port = Number(u.port) || (u.protocol === 'https:' ? 443 : 80);
      const opts = { host: u.hostname.replace(/^\[|\]$/g, ''), port };
      const head = [
        `${method} ${path} HTTP/1.1`, `Host: ${u.host}`, 'Content-Type: application/json', `Content-Length: ${length}`,
        ...(from ? [`X-Forwarded-For: ${from}`] : []), '', ''
      ].join('\r\n');
      const state = { answered: null };
      const onConnect = () => {
        sock.write(head, () => resolve({
          get answered() { return state.answered; },
          close: () => sock.destroy()
        }));
      };
      const sock = u.protocol === 'https:'
        ? tls.connect({ ...opts, servername: u.hostname }, onConnect)
        : net.connect(opts, onConnect);
      sock.on('data', (d) => { state.answered ??= String(d).split('\r\n')[0]; });
      sock.on('error', (e) => { if (!state.answered) reject(e); });
    });
  }

  return { request, hold };
}

export const sleep = (ms) => new Promise(r => setTimeout(r, ms));
