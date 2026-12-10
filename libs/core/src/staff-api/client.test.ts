import { describe, expect, test } from "bun:test";
import { createHash, createHmac } from "node:crypto";
import { staffApiHeaders } from "./client";

// The signature Robtic Staff checks (robtic-staff src/modules/internal-api/connector.ts): HMAC-SHA256 over
// v1, caller, timestamp, nonce, METHOD, path + query, sha256(body), one per line.
describe("connector-signed calls to Robtic Staff", () => {
    test("signs caller, time, nonce, method, path and body with STAFF_CONNECTOR_SECRET", () => {
        process.env.STAFF_CONNECTOR_SECRET = "k".repeat(43);
        const url = "http://robtic-staff:8788/internal/staff/points?x=1";
        const body = JSON.stringify({ guildId: "1", userId: "2", amount: 1 });
        const h = staffApiHeaders("POST", url, body);
        expect(h["x-robtic-connector"]).toBe("system");
        expect(h["x-robtic-nonce"]).toMatch(/^[0-9a-f]{32}$/);
        expect(Math.abs(Number(h["x-robtic-timestamp"]) - Date.now())).toBeLessThan(5_000);
        const text = ["v1", "system", h["x-robtic-timestamp"], h["x-robtic-nonce"], "POST", "/internal/staff/points?x=1", createHash("sha256").update(body).digest("hex")].join("\n");
        expect(h["x-robtic-signature"]).toBe(`v1=${createHmac("sha256", "k".repeat(43)).update(text).digest("hex")}`);
        expect(JSON.stringify(h)).not.toContain("k".repeat(43));
    });
    test("a new nonce every call", () => {
        const a = staffApiHeaders("GET", "http://robtic-staff:8788/internal/staff/role");
        const b = staffApiHeaders("GET", "http://robtic-staff:8788/internal/staff/role");
        expect(a["x-robtic-nonce"]).not.toBe(b["x-robtic-nonce"]);
    });
});
