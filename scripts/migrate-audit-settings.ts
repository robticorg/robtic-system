/**
 * Copies each server's old audit-log channels (`/security channel-set`, stored in the moderation security config) into
 * the new audit log settings (dashboard → Logs). Run once after deploying the audit log.
 *
 *   bun run db:migrate-audit             # dry run: prints what would be created
 *   bun run db:migrate-audit --confirm   # creates the settings
 *
 * A server that already has audit log settings is never touched.
 */
import mongoose from "mongoose";
import { connectDatabase } from "@database/connection";
import { MOD_SECURITY_CONFIG_KEY_PREFIX } from "@constants";
import { AuditLogSettingsRepository } from "@database/repositories";
import { migrateAuditChannels } from "../apps/bot/src/features/audit-log/migrate";

const confirm = process.argv.includes("--confirm");
await connectDatabase(process.env.MONGODB_URI!);

const configs = await mongoose.connection.collection("botconfigs")
    .find({ key: { $regex: `^${MOD_SECURITY_CONFIG_KEY_PREFIX}:` }, botName: "moderation" })
    .toArray();

let created = 0;
let skipped = 0;
for (const doc of configs) {
    const guildId = String(doc.key).slice(MOD_SECURITY_CONFIG_KEY_PREFIX.length + 1);
    const old = (doc.value as { settings?: { auditChannels?: Record<string, string> } } | null)?.settings?.auditChannels;
    const { events, categories } = migrateAuditChannels(old);
    if (!Object.keys(events).length && !Object.keys(categories).length) { skipped++; continue; }
    console.log(`${guildId}: ${Object.keys(events).length} event channels, ${Object.keys(categories).length} category defaults`);
    if (confirm && (await AuditLogSettingsRepository.createIfMissing({ guildId, events, categories, broken: {} }))) created++;
}

console.log(confirm ? `\nCreated settings for ${created} servers (${skipped} had no audit channels).` : `\nDry run — ${configs.length - skipped} servers would be migrated. Add --confirm to write.`);
await mongoose.disconnect();
