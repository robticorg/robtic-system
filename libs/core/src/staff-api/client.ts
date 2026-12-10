import { createHash, createHmac, randomBytes } from "node:crypto";
import { Logger } from "@logger";

/**
 * The internal staff API (the staff bot on the host): one place for its address and auth, shared
 * by staff points (Gateway inline path and the worker) and the `?roles` panel.
 *
 * Reached by its service name on the bots' own network (never a published host port). Override with
 * STAFF_POINTS_API_URL.
 */
const DEFAULT_API_URL = "http://robtic-staff:8788";
const CTX = "staff-api";
/** This bot's name to Robtic Staff (its key there is CONNECTOR_SYSTEM_SECRET). */
const CALLER = "system";

export function staffApiUrl(path: string): string {
    return `${(process.env.STAFF_POINTS_API_URL || DEFAULT_API_URL).replace(/\/+$/, "")}${path}`;
}

/**
 * Headers for a call to Robtic Staff, signed with this bot's connector key (STAFF_CONNECTOR_SECRET, from the admin
 * console's Vault → Connectors; Staff checks it against CONNECTOR_SYSTEM_SECRET). The secret is never sent: the
 * signature covers the caller, a timestamp, a one-time nonce, the method, the path with its query and the body.
 */
export function staffApiHeaders(method: string, url: string, body = ""): Record<string, string> {
    const secret = process.env.STAFF_CONNECTOR_SECRET?.trim();
    if (!secret) Logger.warn("STAFF_CONNECTOR_SECRET is not set: Robtic Staff will refuse this call", CTX);
    const u = new URL(url);
    const timestamp = String(Date.now());
    const nonce = randomBytes(16).toString("hex");
    const signed = ["v1", CALLER, timestamp, nonce, method.toUpperCase(), u.pathname + u.search, createHash("sha256").update(body).digest("hex")].join("\n");
    return {
        "Content-Type": "application/json",
        "x-robtic-connector": CALLER,
        "x-robtic-timestamp": timestamp,
        "x-robtic-nonce": nonce,
        "x-robtic-signature": `v1=${createHmac("sha256", secret ?? "").update(signed).digest("hex")}`,
    };
}

export type StaffRoleType = "staff" | "high" | "owner" | "ship";

export interface StaffRoleInfo {
    roleId: string;
    isStaffRole: boolean;
    /** Position from the bottom of the staff ladder, from 1. `null` for a non-staff role. */
    order: number | null;
    type: StaffRoleType | null;
}

/** The API takes at most this many roles per request. */
const BATCH = 100;

/**
 * Staff info for many roles, by role id — batched 100 per request (`POST /internal/staff/role`).
 * `null` when the API can't be reached or answers with an error: callers show the roles without
 * staff info rather than failing.
 */
export async function getStaffRoles(guildId: string, roleIds: readonly string[]): Promise<Map<string, StaffRoleInfo> | null> {
    const result = new Map<string, StaffRoleInfo>();
    try {
        for (let i = 0; i < roleIds.length; i += BATCH) {
            const url = staffApiUrl("/internal/staff/role");
            const body = JSON.stringify({ guildId, roleIds: roleIds.slice(i, i + BATCH) });
            const res = await fetch(url, {
                method: "POST",
                headers: staffApiHeaders("POST", url, body),
                body,
                signal: AbortSignal.timeout(5_000),
            });
            if (!res.ok) {
                Logger.warn(`${res.status} from /internal/staff/role: ${await res.text().catch(() => "")}`, CTX);
                return null;
            }
            const answer = await res.json() as { results?: StaffRoleInfo[] };
            for (const row of answer.results ?? []) result.set(row.roleId, row);
        }
        return result;
    } catch (err) {
        Logger.warn(`Staff role lookup failed: ${err}`, CTX);
        return null;
    }
}
