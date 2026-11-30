import type { AuditLogSettingsDoc } from "@database/models/AuditLogSettings";
import type { AuditEvent } from "@typings/audit-event";
import type { AnnounceDesign } from "@bot/utils/announce-design";

/**
 * Where one event is posted and with which design, or null when it isn't posted: Logs off, the event turned off, or no
 * channel on the event nor on its category. `design: null` means the category's built-in design.
 */
export function resolveDestination(settings: AuditLogSettingsDoc, loggingOn: boolean, e: AuditEvent): { channelId: string; design: AnnounceDesign | null } | null {
    if (!loggingOn) return null;
    const ev = settings.events[e.event];
    if (ev?.enabled === false) return null;
    const cat = settings.categories[e.category];
    const channelId = ev?.channelId || cat?.channelId || null;
    if (!channelId) return null;
    const design = (ev?.design ?? cat?.design ?? null) as AnnounceDesign | null;
    return { channelId, design };
}
