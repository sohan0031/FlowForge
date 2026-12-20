import { Resolver } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIPv4 } from "node:net";
import { NodeFailure, RUN_LIMITS } from "./execution.engine.js";
import type { HttpHandler, Json } from "./execution.engine.js";

const blocked = new BlockList();
for (const [network, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10],
    ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
    ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
    ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) {
    blocked.addSubnet(network, prefix, "ipv4");
}

export function publicAddress(address: string): boolean {
    return isIPv4(address) && !blocked.check(address, "ipv4");
}

// Only public product attributes are retained. Credentials and arbitrary response fields
// are never copied into execution history.
export function productPayload(value: unknown): Json {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new NodeFailure("INVALID_HTTP_RESPONSE", "Expected a product JSON object");
    }
    const product = value as Record<string, unknown>;
    const result: Record<string, Json> = {};
    for (const key of ["id", "title", "description", "category", "price", "discountPercentage",
        "rating", "stock", "brand", "sku", "weight", "availabilityStatus"]) {
        const item = product[key];
        if (typeof item === "string" && !item.includes("\u0000") && !/[\uD800-\uDFFF]/u.test(item)) result[key] = item;
        else if (typeof item === "number" && Number.isFinite(item)) result[key] = item;
        else if (typeof item === "boolean" || item === null) result[key] = item;
    }
    if (typeof result.id !== "number") throw new NodeFailure("INVALID_HTTP_RESPONSE", "Expected a product identifier");
    return result;
}

export interface HttpTransport {
    resolve(host: string, signal: AbortSignal): Promise<string[]>;
    get(url: URL, address: string, signal: AbortSignal): Promise<{ status: number; contentType: string; body: Buffer }>;
}

const transport: HttpTransport = {
    async resolve(host, signal) {
        signal.throwIfAborted();
        const resolver = new Resolver();
        const cancel = () => resolver.cancel();
        signal.addEventListener("abort", cancel, { once: true });
        try { return await resolver.resolve4(host); }
        finally { signal.removeEventListener("abort", cancel); }
    },
    get(url, address, signal) {
        return new Promise((resolve, reject) => {
            // Connect directly to the verified IP. Keep the approved hostname in TLS SNI,
            // certificate verification and Host. No proxy, pooling, redirects or second DNS lookup.
            const req = request({
                hostname: address, port: 443, servername: url.hostname, path: url.pathname,
                method: "GET", agent: false, signal,
                headers: { Host: url.hostname, Accept: "application/json", "Accept-Encoding": "identity" }
            }, res => {
                const chunks: Buffer[] = [];
                let bytes = 0;
                res.on("error", reject);
                if (res.statusCode !== 200) {
                    res.destroy();
                    reject(new NodeFailure("HTTP_STATUS", "Approved endpoint returned a non-success response"));
                    return;
                }
                if (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity") {
                    res.destroy();
                    reject(new NodeFailure("INVALID_HTTP_RESPONSE", "Unsupported response encoding"));
                    return;
                }
                res.on("data", (chunk: Buffer) => {
                    bytes += chunk.length;
                    if (bytes > RUN_LIMITS.responseBytes) {
                        req.destroy(new NodeFailure("PAYLOAD_LIMIT", "HTTP response exceeds the allowed size"));
                        return;
                    }
                    chunks.push(chunk);
                });
                res.on("end", () => resolve({ status: res.statusCode ?? 0,
                    contentType: res.headers["content-type"] ?? "", body: Buffer.concat(chunks) }));
            });
            req.on("socket", socket => {
                socket.once("connect", () => {
                    if (socket.remoteAddress !== address) req.destroy(new NodeFailure("HTTP_BLOCKED", "Unsafe connection destination"));
                });
            });
            req.on("error", reject);
            req.end();
        });
    }
};

export function createHttpHandler(client: HttpTransport = transport): HttpHandler {
    return async (config, context) => {
        if (config.method !== "GET" || !/^https:\/\/dummyjson\.com\/products\/[1-9]\d{0,5}$/.test(config.url) ||
            !Number.isInteger(config.timeoutMs) || config.timeoutMs < 100 || config.timeoutMs > 10000) {
            throw new NodeFailure("HTTP_BLOCKED", "HTTP configuration is not approved");
        }
        const url = new URL(config.url);
        const signal = AbortSignal.any([context.signal, AbortSignal.timeout(config.timeoutMs)]);
        try {
            const addresses = await client.resolve(url.hostname, signal);
            signal.throwIfAborted();
            if (!addresses.length || addresses.some(address => !publicAddress(address))) {
                throw new NodeFailure("HTTP_BLOCKED", "Unsafe destination resolution");
            }
            const response = await client.get(url, addresses[0]!, signal);
            signal.throwIfAborted();
            if (response.status !== 200) throw new NodeFailure("HTTP_STATUS", "Approved endpoint returned a non-success response");
            if (response.body.length > RUN_LIMITS.responseBytes) throw new NodeFailure("PAYLOAD_LIMIT", "HTTP response exceeds the allowed size");
            if (!/^application\/json(?:\s*;|$)/i.test(response.contentType)) {
                throw new NodeFailure("INVALID_HTTP_RESPONSE", "Expected a JSON response");
            }
            let value: unknown;
            try { value = JSON.parse(response.body.toString("utf8")); }
            catch { throw new NodeFailure("INVALID_HTTP_RESPONSE", "Malformed JSON response"); }
            return productPayload(value);
        } catch (cause) {
            if (signal.aborted) throw new NodeFailure("HTTP_TIMEOUT", "HTTP request timed out");
            if (cause instanceof NodeFailure) throw cause;
            throw new NodeFailure("HTTP_FAILED", "Approved HTTP request failed");
        }
    };
}
