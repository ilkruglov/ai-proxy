# AI Proxy

This is a simple proxy for AI services.

## Sponsorship

This project is sponsored by [ChatWise](https://chatwise.app), the fastest AI chatbot that works for any LLM.

## Usage

Replace your API domain with the domain of the proxy deployed on your server. For example:

- Gemini:
  - from `https://generativelanguage.googleapis.com/v1beta`
  - to`https://your-proxy/generativelanguage/v1beta`
- OpenAI:
  - from `https://api.openai.com/v1`
  - to `https://your-proxy/openai/v1`
- Anthropic:
  - from `https://api.anthropic.com/v1`
  - to `https://your-proxy/anthropic/v1`
- Groq:
  - from `https://api.groq.com/openai/v1`
  - to `https://your-proxy/groq/openai/v1`
- Perplexity:
  - from `https://api.perplexity.ai`
  - to `https://your-proxy/pplx`
- Mistral:
  - from `https://api.mistral.ai`
  - to `https://your-proxy/mistral`
- OpenRouter:
  - from `https://openrouter.ai/api`
  - to `https://your-proxy/openrouter`
- xAI:
  - from `https://api.x.ai`
  - to `https://your-proxy/xai`
- Cerebras:
  - from `https://api.cerebras.ai`
  - to `https://your-proxy/cerebras`
- fal.ai:
  - from `https://fal.run` (sync inference) to `https://your-proxy/fal`
  - from `https://queue.fal.run` (queue) to `https://your-proxy/fal-queue`
  - from `https://api.fal.ai` (platform API) to `https://your-proxy/fal-api`
  - from `https://rest.fal.ai` (realtime tokens, JWKS) to `https://your-proxy/fal-rest`
  - from `https://v3.fal.media` (file CDN) to `https://your-proxy/fal-media`
  - from `wss://ws.fal.run` (HTTP-over-WebSockets) to `wss://your-proxy/fal-ws`
- Kling AI:
  - global: from `https://api-singapore.klingai.com` to `https://your-proxy/kling`
  - China: from `https://api-beijing.klingai.com` to `https://your-proxy/kling-cn`
- Black Forest Labs (FLUX):
  - from `https://api.bfl.ai` to `https://your-proxy/bfl`
  - EU region: from `https://api.eu.bfl.ai` to `https://your-proxy/bfl-eu`
  - US region: from `https://api.us.bfl.ai` to `https://your-proxy/bfl-us`
- ElevenLabs:
  - from `https://api.elevenlabs.io` to `https://your-proxy/elevenlabs`
  - EU residency: from `https://api.eu.residency.elevenlabs.io` to `https://your-proxy/elevenlabs-eu`
  - India residency: from `https://api.in.residency.elevenlabs.io` to `https://your-proxy/elevenlabs-in`
  - Singapore residency: from `https://api.sg.residency.elevenlabs.io` to `https://your-proxy/elevenlabs-sg`

### Notes on media providers (fal.ai, Kling, BFL, ElevenLabs)

- Authentication headers are passed through as-is: fal.ai `Authorization: Key ...`, Kling `Authorization: Bearer <JWT>` (signed client-side from AccessKey/SecretKey), BFL `x-key`, ElevenLabs `xi-api-key`.
- WebSocket endpoints are proxied transparently by the Node server (`server.ts`) via raw upgrade passthrough: fal `wss://your-proxy/fal-ws/{model_id}` and `wss://your-proxy/fal/{app}/realtime`, ElevenLabs realtime TTS/STT and Agents via `wss://your-proxy/elevenlabs/...`. Deployments that run `main.ts` on other runtimes (e.g. edge workers) do not get WS support.
- Running behind an egress HTTP proxy (e.g. a local VPN): WebSocket passthrough honors `https_proxy` automatically (CONNECT tunnel, including `user:pass@` Basic auth and `https://` proxies); for regular HTTP routes set `NODE_USE_ENV_PROXY=1` (Node 24+) so `fetch` honors it too.
- Some responses contain absolute upstream URLs which bypass the proxy when followed: fal queue `status_url`/`response_url`/`cancel_url`, BFL `polling_url` (may point to a regional cluster), result file links (fal.media, BFL delivery URLs, Kling CDN).
- Webhooks (fal `?fal_webhook=`, Kling `callback_url`, BFL `webhook_url`) are delivered by the provider directly to your callback host, not through this proxy.
- The timeout for receiving upstream response headers is 10 minutes for `/fal`, 5 minutes for all ElevenLabs regions, and 1 minute for other routes. Response streams can continue after headers arrive. Prefer the queue/async APIs for long jobs.
- Multipart and chunked uploads are streamed with backpressure and byte-count limits. The default request-body limit is 100 MiB for general routes and 5 GiB for ElevenLabs; provider-specific file limits still apply. An explicit `MAX_BODY_BYTES` applies to all routes unless `ELEVENLABS_MAX_BODY_BYTES` overrides it.

### ElevenLabs WebSockets and signed URLs

Use `wss://your-proxy/elevenlabs/...` (or a regional prefix) for TTS, STT, and Agents. Paths, query parameters and WebSocket frames pass through unchanged, apart from the proxy's own authentication ticket:

- TTS: `/v1/text-to-speech/{voice_id}/stream-input`
- Eleven v3 dialogue: `/v1/text-to-dialogue/stream-input` (v3 does not use the TTS WebSocket endpoint)
- Realtime STT: `/v1/speech-to-text/realtime`
- Agents: `/v1/convai/conversation`

Responses from `GET /elevenlabs/v1/convai/conversation/get-signed-url` (including regional equivalents) automatically rewrite `signed_url` to this proxy. The ElevenLabs signature and other query bytes are preserved. With `PROXY_AUTH_TOKEN` enabled, the URL also includes a 60-second, path-bound proxy ticket so a browser can connect without custom headers. Start the connection within 60 seconds; an established connection is not closed when its ticket expires. A ticket can be reused for the same path and query until expiry.

Set `PUBLIC_PROXY_URL=https://your-proxy` when TLS terminates at a reverse proxy. A mount prefix is supported, e.g. `https://example.com/ai` if the reverse proxy strips `/ai` before forwarding. Without this variable, generated URLs use the incoming request's origin. Forwarded headers are not used to infer the public address.

For other browser WebSocket connections, your backend obtains a ticket with `POST /ws-ticket`. Authenticate this request with `x-proxy-token` and send a JSON `path` containing the internal provider prefix and all provider query parameters. Return the resulting `url` to your authenticated browser client; keep the shared proxy secret on your backend.

```js
// Backend: providerToken is a short-lived ElevenLabs token obtained separately.
const path = `/elevenlabs/v1/speech-to-text/realtime?model_id=scribe_v2_realtime&token=${encodeURIComponent(providerToken)}`
const response = await fetch(`${proxyBase}/ws-ticket`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-proxy-token": process.env.PROXY_AUTH_TOKEN,
  },
  body: JSON.stringify({ path }),
})
if (!response.ok) throw new Error(`Ticket request failed: ${response.status}`)
const { url } = await response.json() // Return this URL to the browser.

// Browser: const socket = new WebSocket(url)
```

The ticket is removed before forwarding and cannot authorize another path, modified query, or HTTP request. Server-side WebSocket clients can continue using the `x-proxy-token` header. When proxy authentication is disabled, `/ws-ticket` returns a URL without a ticket. Ticket responses use `Cache-Control: no-store`.

### Custom routes

Extra routes can be added without a code change via the `EXTRA_PROXIES` environment variable:

```bash
EXTRA_PROXIES='[{"pathSegment":"foo","target":"https://api.foo.example","timeout":120000}]'
```

### Authentication

By default the proxy is **open** (anyone who can reach it can use it). Set `PROXY_AUTH_TOKEN` to require a shared secret in the `x-proxy-token` header; the header is stripped before forwarding. WebSocket upgrades also accept short-lived, path-bound tickets issued through `/ws-ticket` or an ElevenLabs signed URL response. The root path `/` stays open for health checks.

> **Set `PROXY_AUTH_TOKEN` whenever the proxy is reachable by anyone but you.** Without it, `/custom-model-proxy` is an open relay that anyone can use to send requests through your server, and the path-prefix routes will spend your upstream API quota for them.

### Security tuning

| Env                                | Default                                            | Purpose                                                                                           |
| ---------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `PROXY_AUTH_TOKEN`                 | _(unset, open)_                                    | Shared secret required in the `x-proxy-token` header.                                             |
| `MAX_BODY_BYTES`                   | `104857600` (100 MB)                               | Reject request bodies larger than this with `413` (caps memory/bandwidth abuse).                  |
| `ELEVENLABS_MAX_BODY_BYTES`        | `5368709120` (5 GiB), or explicit `MAX_BODY_BYTES` | Override the streaming upload limit for all ElevenLabs regions.                                   |
| `PUBLIC_PROXY_URL`                 | Incoming origin                                    | Public HTTP(S) base URL for generated WebSocket URLs, including an optional mount prefix.         |
| `WS_IDLE_TIMEOUT_MS`               | `600000` (10 min)                                  | Close WebSocket tunnels with no traffic for this long (frees abandoned sockets).                  |
| `CUSTOM_MODEL_PROXY_ALLOW_PRIVATE` | _(unset)_                                          | When `1`, lets `/custom-model-proxy` reach private/loopback addresses. Leave unset in production. |

`/custom-model-proxy` relays to an arbitrary `?url=`. It only accepts `http(s)` and, unless `CUSTOM_MODEL_PROXY_ALLOW_PRIVATE=1`, refuses targets that resolve to loopback, link-local, cloud-metadata or RFC1918 addresses (SSRF protection). The path-prefix routes are restricted to their configured upstreams.

## Hosted by ChatWise

Use the hosted API, for example OpenAI `https://ai-proxy.chatwise.app/openai/v1`

## Deployment

Deploy this as a Docker container, check out [Dockerfile](./Dockerfile):

```bash
docker build -t ai-proxy .
docker run -d --name ai-proxy --restart unless-stopped \
  -p 3000:3000 \
  -e PROXY_AUTH_TOKEN=change-me \
  ai-proxy
```

The image has a built-in health check on `/`.

## Development

```bash
bun install
bun run dev          # dev server with reload (tsx, node runtime)
bun test             # test suite (incl. e2e of the production build)
bun run typecheck    # tsc --noEmit
bun run format       # prettier
```

## License

MIT.
