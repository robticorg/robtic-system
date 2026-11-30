import type { AuditLogSettingsDoc } from "@database/models/AuditLogSettings";
import type { AuditEvent } from "@typings/audit-event";
import type { AnnounceDesign } from "@bot/utils/announce-design";

/**
 * Where one event is posted and with which design, or null when it isn't posted: Logs off, the event turned off, or no
 * channel on the event nor on its category, or it happened in a channel the category ignores. `design: null` means the
 * category's built-in design. `parentsOf` gives a channel's parent, then its parent's (thread → channel → category).
 */
export function resolveDestination(
    settings: AuditLogSettingsDoc, loggingOn: boolean, e: AuditEvent, parentsOf: (channelId: string) => string[] = () => [],
): { channelId: string; design: AnnounceDesign | null } | null {
    if (!loggingOn) return null;
    const ev = settings.events[e.event];
    if (ev?.enabled === false) return null;
    const cat = settings.categories[e.category];
    if (isIgnored(cat?.ignoreIds, e, parentsOf)) return null;
    const channelId = ev?.channelId || cat?.channelId || null;
    if (!channelId) return null;
    const design = (ev?.design ?? cat?.design ?? null) as AnnounceDesign | null;
    return { channelId, design };
}

/** Whether the event happened in an ignored channel, in a thread of one, or under an ignored category. */
function isIgnored(ignoreIds: string[] | undefined, e: AuditEvent, parentsOf: (channelId: string) => string[]): boolean {
    if (!ignoreIds?.length || !e.channelId) return false;
    const ignored = new Set(ignoreIds);
    // A deleted channel is gone from the cache; its parent was saved with the event.
    const saved = typeof e.extra?.parentId === "string" ? [e.extra.parentId] : [];
    return [e.channelId, ...parentsOf(e.channelId), ...saved].some((id) => ignored.has(id));
}
