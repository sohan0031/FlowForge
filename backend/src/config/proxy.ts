import { isIP } from "node:net";

export function listenerConfig(source = process.env) {
    const host = source.API_HOST ?? "127.0.0.1";
    const proxy = source.TRUST_PROXY_IP;
    if (!["127.0.0.1", "0.0.0.0"].includes(host) ||
        (proxy !== undefined && isIP(proxy) !== 4) ||
        (source.NODE_ENV === "production" && host === "0.0.0.0" && !proxy)) {
        throw new Error("Invalid API listener or trusted proxy configuration");
    }
    return { host, trusted: proxy ? ["loopback", proxy] : ["loopback"] };
}
