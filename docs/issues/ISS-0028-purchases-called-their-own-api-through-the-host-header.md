# ISS-0028 — Data, cable, electricity and education purchases call the server's own API at an address taken from the Host header

Severity: High · Status: Fixed
Affects: `POST /data/buy`, cable, electricity and education purchases (and their validation steps)
Where: `src/server/modules/{data,cables,electricity,education}/*.controller.ts`, now `src/server/lib/self-url.ts`

## What is wrong

Each purchase first fetches the provider catalogue from this server's own `/api/v1/direct/*` endpoint, over HTTP, at

```
`${host.includes("localhost") ? "http" : "https"}://${req.headers.host}/api/v1/direct/…`
```

with the caller's `Authorization` header attached.

1. **It fails on any host that is not localhost and not served over TLS.** On `127.0.0.1:3300` the request goes to `https://127.0.0.1:3300` and dies with `EPROTO … packet length too long`; the customer sees an Error dialog with an OpenSSL message instead of buying. The same happens behind an internal hostname or a proxy that speaks plain HTTP to the app.
2. **The caller chooses where the request goes.** The Host header is request input. Anyone with an account can send a purchase with `Host: <any address>` and make the server issue a GET there, carrying their token (server-side request forgery: the internal network, cloud metadata addresses).
3. It is a full HTTP round trip to itself, through the rate limiter, for data the process could read directly.

## Fix

`selfOrigin()` (`src/server/lib/self-url.ts`) builds the address from configuration: `BACKEND_ENDPOINT` (the site's own origin, as [DEPLOYMENT.md](../DEPLOYMENT.md) already documents), else this process on `http://127.0.0.1:$PORT`. The four controllers use `selfApiUrl("/api/v1/direct/…")`; nothing reads the Host header any more. Test: `tests/unit/self-url.test.ts`.

Not done here: calling the catalogue code in-process instead of over HTTP (point 3). That belongs to the services move of ADR 0006 for these modules.

## How it was found

The walkthrough's data purchase on the production build: the Error dialog showed the OpenSSL message. The mock provider's log showed no purchase call, so the failure was before the provider.
