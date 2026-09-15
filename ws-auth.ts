import { createHmac, timingSafeEqual } from "node:crypto"

const TICKET_TTL_MS = 60_000

// Tickets authorize one exact internal path + query, never the whole proxy.
export const createWsTicket = (path: string): string => {
  const secret = process.env.PROXY_AUTH_TOKEN
  if (!secret) throw new Error("PROXY_AUTH_TOKEN is required to issue tickets")
  const expires = String(Date.now() + TICKET_TTL_MS)
  const signature = createHmac("sha256", secret)
    .update(`${expires}\n${path}`)
    .digest("base64url")
  return `${expires}.${signature}`
}

export const isWsTicketValid = (path: string, ticket: string): boolean => {
  const secret = process.env.PROXY_AUTH_TOKEN
  const match = /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(ticket)
  if (!secret || !match) return false
  const expires = Number(match[1])
  const now = Date.now()
  if (expires <= now || expires > now + TICKET_TTL_MS) return false
  const expected = createHmac("sha256", secret)
    .update(`${match[1]}\n${path}`)
    .digest("base64url")
  return timingSafeEqual(Buffer.from(expected), Buffer.from(match[2]))
}

// URLSearchParams.delete() would re-encode ElevenLabs' signed query. Preserve
// all other query bytes, including percent-encoding and parameter ordering.
export const stripWsTicket = (url: URL): void => {
  url.search = url.search
    .slice(1)
    .split("&")
    .filter(
      (part) =>
        decodeURIComponent(part.split("=")[0].replace(/\+/g, " ")) !==
        "proxy_ticket",
    )
    .join("&")
}

export const publicWebSocketUrl = (requestUrl: URL, path: string): string => {
  const base = new URL(process.env.PUBLIC_PROXY_URL || requestUrl.origin)
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  ) {
    throw new Error(
      "PUBLIC_PROXY_URL must be an http(s) URL without credentials, query or fragment",
    )
  }
  const prefix = base.pathname.replace(/\/$/, "")
  const scheme = base.protocol === "https:" ? "wss:" : "ws:"
  return `${scheme}//${base.host}${prefix}${path}`
}

export const authenticatedWebSocketUrl = (
  requestUrl: URL,
  path: string,
): string => {
  const url = publicWebSocketUrl(requestUrl, path)
  if (!process.env.PROXY_AUTH_TOKEN) return url
  return `${url}${path.includes("?") ? "&" : "?"}proxy_ticket=${createWsTicket(path)}`
}
