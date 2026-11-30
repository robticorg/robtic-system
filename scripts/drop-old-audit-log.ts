/**
 * Drops the old `auditlogs` collection in the bot's main database: every raw gateway packet the bot used to save, never
 * deleted. Replaced by the robtic_audit database. Irreversible — run only once the owner has approved it.
 *
 *   bun run db:drop-old-audit-log         # prints how many documents it holds
 *   bun run db:drop-old-audit-log --yes   # drops it
 */
import mongoose from "mongoose";
import { connectDatabase } from "@database/connection";

await connectDatabase(process.env.MONGODB_URI!);
const db = mongoose.connection.db!;
const exists = (await db.listCollections({ name: "auditlogs" }).toArray()).length > 0;
if (!exists) {
    console.log("No auditlogs collection — nothing to do.");
} else {
    const count = await db.collection("auditlogs").estimatedDocumentCount();
    console.log(`auditlogs holds about ${count} documents.`);
    if (process.argv.includes("--yes")) {
        await db.dropCollection("auditlogs");
        console.log("Dropped.");
    } else {
        console.log("Not dropped. Add --yes to drop it (irreversible).");
    }
}
await mongoose.disconnect();
