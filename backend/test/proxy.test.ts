import { test } from "node:test";
import assert from "node:assert/strict";
import { listenerConfig } from "../src/config/proxy.js";

test("API defaults to loopback and trusts only local proxy connections", () => {
    assert.deepEqual(listenerConfig({}), { host: "127.0.0.1", trusted: ["loopback"] });
});

test("Container listener requires a single valid proxy IPv4 address in production", () => {
    const config = { NODE_ENV: "production", API_HOST: "0.0.0.0" };
    assert.throws(() => listenerConfig(config));
    for (const ip of ["*", "172.31.247.0/24", "loopback", "invalid"]) {
        assert.throws(() => listenerConfig({ ...config, TRUST_PROXY_IP: ip }));
    }
    assert.deepEqual(listenerConfig({ ...config, TRUST_PROXY_IP: "172.31.247.2" }),
        { host: "0.0.0.0", trusted: ["loopback", "172.31.247.2"] });
});
