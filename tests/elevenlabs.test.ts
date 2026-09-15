import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import app, { proxies } from "../main"

let upstream: ReturnType<typeof Bun.serve>
const originals = new Map<(typeof proxies)[number], string>()

beforeAll(() => {
  upstream = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url)
      if (url.pathname.endsWith("/get-signed-url")) {
        if (url.searchParams.get("agent_id") === "invalid-json")
          return new Response("invalid")
        if (url.searchParams.get("agent_id") === "invalid-url")
          return Response.json({ signed_url: "http://" })
        if (url.searchParams.get("agent_id") === "missing-url")
          return Response.json({})
        if (url.searchParams.get("agent_id") === "error")
          return Response.json({ detail: "rate limited" }, { status: 429 })
        const json = JSON.stringify({
          signed_url:
            "wss://api.elevenlabs.io/v1/convai/conversation?agent_id=test&conversation_signature=A%2FB%2BC%3D",
          conversation_id: "conv-test",
        })
        return new Response(json, {
          headers: {
            "content-type": "application/json",
            "content-length": String(Buffer.byteLength(json)),
            etag: '"old"',
          },
        })
      }
      return Response.json({
        path: url.pathname,
        bytes: (await req.arrayBuffer()).byteLength,
      })
    },
  })
  for (const route of proxies.filter((p) =>
    p.pathSegment.startsWith("elevenlabs"),
  )) {
    originals.set(route, route.target)
    route.target = `http://127.0.0.1:${upstream.port}`
  }
})

afterAll(() => {
  upstream.stop(true)
  for (const [route, target] of originals) route.target = target
})

describe("ElevenLabs compatibility", () => {
  test("returns 502 for malformed signed URL responses and preserves API errors", async () => {
    for (const agent of ["invalid-json", "invalid-url", "missing-url"]) {
      const res = await app.request(
        `/elevenlabs/v1/convai/conversation/get-signed-url?agent_id=${agent}`,
      )
      expect(res.status).toBe(502)
    }
    const res = await app.request(
      "/elevenlabs/v1/convai/conversation/get-signed-url?agent_id=error",
    )
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ detail: "rate limited" })
  })

  test("routes Singapore requests", async () => {
    const res = await app.request("/elevenlabs-sg/v1/models")
    expect(res.status).toBe(200)
    expect((await res.json()).path).toBe("/v1/models")
  })

  test("rewrites signed URLs including the public mount path and keeps provider credentials", async () => {
    process.env.PUBLIC_PROXY_URL = "https://proxy.example/ai"
    process.env.PROXY_AUTH_TOKEN = "test-secret"
    try {
      const res = await app.request(
        "/elevenlabs/v1/convai/conversation/get-signed-url?agent_id=test",
        { headers: { "x-proxy-token": "test-secret" } },
      )
      expect(res.status).toBe(200)
      const body = await res.json()
      const url = new URL(body.signed_url)
      expect(url.origin).toBe("wss://proxy.example")
      expect(url.pathname).toBe("/ai/elevenlabs/v1/convai/conversation")
      expect(url.search).toStartWith(
        "?agent_id=test&conversation_signature=A%2FB%2BC%3D",
      )
      expect(url.searchParams.has("proxy_ticket")).toBe(true)
      expect(body.conversation_id).toBe("conv-test")
      expect(res.headers.get("etag")).toBeNull()
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(res.headers.get("content-length")).toBeNull()
    } finally {
      delete process.env.PUBLIC_PROXY_URL
      delete process.env.PROXY_AUTH_TOKEN
    }
  })

  test("accepts uploads beyond the general limit only on ElevenLabs routes", async () => {
    process.env.MAX_BODY_BYTES = "8"
    process.env.ELEVENLABS_MAX_BODY_BYTES = "32"
    try {
      const ok = await app.request("/elevenlabs/v1/speech-to-text", {
        method: "POST",
        body: "a".repeat(16),
      })
      expect(ok.status).toBe(200)
      expect((await ok.json()).bytes).toBe(16)
      const rejected = await app.request("/elevenlabs/v1/speech-to-text", {
        method: "POST",
        headers: { "content-length": "33" },
        body: "a".repeat(33),
      })
      expect(rejected.status).toBe(413)
      const other = await app.request("/unknown/v1/upload", {
        method: "POST",
        headers: { "content-length": "16" },
        body: "a".repeat(16),
      })
      expect(other.status).toBe(413)
    } finally {
      delete process.env.MAX_BODY_BYTES
      delete process.env.ELEVENLABS_MAX_BODY_BYTES
    }
  })
})
