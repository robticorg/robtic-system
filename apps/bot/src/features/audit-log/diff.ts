import { PermissionsBitField } from "discord.js";
import type { AuditChange } from "@typings/audit-event";

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The listed fields whose value differs between `before` and `after`. */
export function diffFields(before: object, after: object, keys: string[]): AuditChange[] {
    const b = before as Record<string, unknown>;
    const a = after as Record<string, unknown>;
    return keys.filter((k) => !same(b[k], a[k])).map((k) => ({ key: k, before: b[k] ?? null, after: a[k] ?? null }));
}

const FLAGS = Object.entries(PermissionsBitField.Flags) as [string, bigint][];

/** Permission names gained and lost between two bitfields. */
export function permissionDiff(before: bigint | string | number | null | undefined, after: bigint | string | number | null | undefined): { added: string[]; removed: string[] } {
    const b = BigInt(before ?? 0);
    const a = BigInt(after ?? 0);
    return {
        added: FLAGS.filter(([, bit]) => (a & bit) === bit && (b & bit) !== bit).map(([n]) => n),
        removed: FLAGS.filter(([, bit]) => (b & bit) === bit && (a & bit) !== bit).map(([n]) => n),
    };
}

/** A permissions change as one entry: before = removed names, after = added names. Null when nothing changed. */
export function permissionChange(key: string, before: bigint | string | number | null | undefined, after: bigint | string | number | null | undefined): AuditChange | null {
    const d = permissionDiff(before, after);
    return d.added.length || d.removed.length ? { key, before: d.removed, after: d.added } : null;
}
