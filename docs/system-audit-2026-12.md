# System Bot audit (2026-12-10)

Scope: robtic-system only (apps/bot, apps/worker, internal-api/invites, libs/*, scripts). ITC apps not touched.
Method: every source file read in order (≈41k lines), plus a TypeScript-API dead-code scan (unused files, exports, repository methods).

## 1. Bugs

| # | Where | Problem |
|---|---|---|
| B1 | jail / mute / warn (`applyLevelRole`) | Punishment roles come from `BRANCH_CONFIG` = **Robtic's own server role ids**, applied in every server (fails silently elsewhere). |
| B2 | `Note` model / `/note` / `/profile` | Notes have **no guildId**: a note written in server A shows in `/profile` in every server (privacy). |
| B3 | core/status | Status panel seeds `crash-monitor` / `memory-monitor` services that no longer exist, so the panel is never "healthy". |
| B4 | utils/moderation/security | `getModerationSecurityConfig` is read on every kick/ban/role event, uncached, and **writes back to Mongo** whenever normalising changes anything. |

## 2. Performance

- **About 6 uncached Mongo reads per message in every server**:
  - `XPSettingsRepository.get` up to 4× (isExcludedChannel twice, isSupportChannel, hasAllowedRole).
  - `getCommandsChannel` in commands-channel-guard.
  - `getLineConfig` in the line event.
  - Fix: cache XPSettings and the commands/line config (30–60 s), like the other settings repositories already do.
- Combo scheduler: every 30 s, for every server, it loads all users' combo stats to pick a champion, then exits when no champion role is set. Fix: check the setting first.
- `getUserComboRank` loads all active combos to rank one user.
- About 8 separate MessageCreate listeners, each re-checking bot and guild.
- Credits booster tracking calls `guild.members.fetch()` (the whole member list) on boost drops, only to feed an economy that never pays out.

## 3. Dead code (no behaviour change when removed)

- **Junk and empty files**:
  - Root file `&1`.
  - Empty packages `libs/cache` and `libs/events`; empty `libs/shared/index.ts` and `core/user-settings/index.ts`.
  - Unused types: types/admin-config, types/user-settings, profile leaderboard types.
  - `constants/admin-config`, `utils/delay.ts`.
- **libs/sdk**: the Discord Activity (embedded app) layer is unused.
- **Metric bus** (`core/metrics`, `publishMetric` in 4 files): nothing can ever subscribe.
- **Dead models and repositories**:
  - ServiceTier, StreakRecovery, StreakReward, StreakRewardClaim.
  - Membership (model + repository), PartnerServer (model + repository), RewardTransactionRepository.
- **About 95 unused repository methods**, left over from the config slash commands removed on 2026-12-08.
- **Smaller unused functions**: awardComboPoint, isClaimable/isStreakExpired, the line-image setters.
- **Dead handlers in the bot**:
  - features/logging components (`setup_log_*`).
  - The `reason_create_*` modal.
  - The `profile_settings_lang_*` buttons.
  - Legacy all-in-one punish customId parsing (requests expire after 30 days; the format changed on 2026-11-13).
- **features/panels**:
  - `definitions/rules.ts` (209 lines) is unused.
  - panelList/Send/Delete and the autocomplete helpers are unused; only `panelButtonHandler` is live.
  - The 6-file registry can become 1 file.
- **shortcuts**: `build-shortcut-embed.ts` and `resolve-trigger.ts` are unused.
- **top**: `buildRankPage`, `formatRow` and `utils/format-value.ts` are unused.
- **Unused dependencies**: `node-cron`, `@node-rs/argon2`, `dotenv` (Bun loads .env itself), and eslint plus its 2 plugins (there is no eslint config).
- **Orphan script**: `scripts/info-check.ts` is not in package.json.

## 4. Duplication

- **jail / mute commands** (~300 lines each) have the same add/remove/appeal/list structure.
  - `applyLevelRole` is copied 3×.
  - The proof-flow block is copied 3×.
  - The reason/case autocomplete is copied 3×.
- **The permission ladder is implemented 3×**: checkPermissions, hasModerationAccess and help `canRun`. They can drift apart.
- **Two i18n systems**: `L()` (server language) and `utils/lang t()` + messages.json (used by profile, roles panel, verify-invoker and parts of the moderation commands).
- **Dashboard-builder renderer copied**: `tempvoice/utils/board.ts` re-implements `utils/announce-design.ts`.
- **Placeholder filler copied 3×**: welcome, invites and level-up each have their own `[user]/[username]/[server]/[#id]` filler.
- **Two canvas card renderers**: `render-card.ts` and `render-level-card.ts` (same decode, text-fit and avatar-circle code). The avatar fetch is copied 3×.
- **Redis stream producers**: `audit-stream` and `copy-stream` match almost line for line.
- **"AI" classifiers** (rules only): they run the same regex checks twice, and the word list is duplicated.
- **Repository patterns**:
  - `code === 11000` is repeated ~10×.
  - Racy findOne+create `findOrCreate` appears in ~8 repositories.
  - `ReasonRepository.findOwn` is the same as `findByKey`.
  - ServerConfigRepository has 3 caches.
- **Combo partners** are cached twice (in memory and in Redis).
- **Invites**: announce-join and announce-leave share the same tail.
- **Events.Error** is handled twice.
- **Worker**: the SNOWFLAKE regex and validate pattern are copied into 5 processors.

## 5. Structure

- **One function per file, plus barrel files that only re-export.** Merge each into one module:
  - core/combo (14 files) → 1
  - streak (8) → 1
  - xp level math (3) → 1
  - loader (9) → 3
  - registration (3) → 1
  - points award-* wrappers → 1
  - libs/utils (14) → 4
  - utils/access (8) → 1
  - utils/interaction (9) → 1
  - xp services (12) → 4
  - moderation/security (13) → 3
  - combo feature (~25) → ~6
  - decay (4) → 1
  - activity-log embeds (11) → 1
- **Commands used as libraries**: `executeWarn/Mute/Ban`, the limits and `punishBlocker` are imported from `*.command.ts` files (warn-steps even uses a dynamic import to dodge a cycle). Move them to `utils/moderation/punish.ts`.
- `setup-guild-guard` imports remote-config by a relative path.
- Stale text: the music manifest mentions "/music list"; grant-voice-xp has imports placed after a function body.

## 6. Legacy systems that need an owner decision

1. **Credits reward economy**: never pays out. The calculator has no caller, yet booster, server-tag and invite-credit tracking still feed it. Only live use: the invite bonus % on `/invites`.
2. **Support-session tracker plus staff points**:
   - SupportSession, services/community/support and the claim/intrusion/staff-chat trackers.
   - About 200 lines of community/message-create.
   - `/check staff`, the `/profile` staff tab, and the staff fields in ActivityXP.
   - Staff work now lives in the Staff bot.
3. **Four log systems**:
   - The audit-log feature (new).
   - LogConfig keys.
   - The `/security` moderation-security audit channels and rules.
   - The `/set-log-guild` central server-log guild (it also mirrors every audit event).
4. **Three panel systems**: `/info` + `/option` (InfoPanel), the dashboard Panels page (GuildPanel), and the static panels (only the activity-system one is left).
5. **Combo settings page inside `/combo`**: this is config in Discord, against the "config only on dashboard" rule.
6. **Two server allowlists**: the admin-console shared list, and the bot's own AllowedGuild + seed ids + `!guild`.
7. **Migrations that run on every start**:
   - migrateLevelSplit, migrateSingleLevel, backfillDecayClocks.
   - migrateChatCommands, migrateLegacyShortcuts, dropRetiredIndexes.
   - The audit-settings migration.
8. **Containers**: System runs 5 containers (≈857 MB): gateway 420 MB, standby 112, worker-1 128, worker-2 119, invites-api 78.
   - invites-api serves 2 reads the bot already falls back to doing itself.
   - The worker queues that matter are global-concurrency 1, so one worker is enough.
9. **The status panel in Discord** (status.robtic.org now exists).

## 7. Kept as is (checked, fine)
audit-log feature, AI questions, autoreply, tempvoice, invites core, discord-outbox, gateway leadership, plugin points, prefix router, help, house style, worker processors, audit saver / message copier.

---

# Refactor done (branch refactor/system-audit)

429 files changed, about 13,000 lines removed, 450 added. Typecheck clean; `bun test` 13/13 (with the bot preload); every `test:*` check passes; every bot module and worker processor imports; both entry points build.

**Removed (owner decisions, 2026-12-10):**
- Credits economy (booster/server-tag/invite-credit tracking, 5 models, reward checks); `/invites` no longer shows "Bonus".
- Support-session tracker, staff points, `/check staff`, the `/profile` staff section and tab, moderation points. Support channels now earn chat XP like any other channel (unless excluded).
- `/security` rules + audit channels, `/set-log-guild` central log server (its categories in that server stay until deleted by hand).
- In-Discord status panel (`/system status`); `/system reload` stays.
- `/info` + `/option` panels (5 stored panels stop answering).
- Combo settings page in `/combo`.
- The bot's own allowlist (AllowedGuild, seed ids, `!guild`): the admin console's shared list decides (production: System is open to every server).
- 7 startup migrations, plus the one-time guild-command cleanup (production checked: nothing left to migrate).
- invites-api container + `internal-api/`, `libs/internal-api`, `libs/internal-client`, `libs/sdk`; worker-2; standby gateway + leader lock + split-brain checks. Prod compose: one Gateway, one worker.

**Bugs fixed:**
- Punishment roles: only touched where they exist (Robtic's server); elsewhere no more failing role calls.
- Notes are per server (old notes without a server still show in Robtic's own servers).
- A server's line image is re-read every 5 minutes (was cached until restart; a new upload never showed).
- `connectDatabase` installed its own SIGINT handler that exited before the graceful shutdown steps ran.

**Speed:** server settings and XP settings cached for a minute (was about 6 Mongo reads per message per server); the combo scheduler skips champion stats where no champion role is set.

**Cleaned up:**
- ~80 unused repository methods.
- Dead models, files and handlers; the metric bus; legacy punishment button formats; unused dependencies (node-cron, argon2, dotenv, eslint); empty packages.
- One permission ladder (`commandGate`) shared by the slash/prefix gate and `/help`.
- `isDuplicateKey`; one dashboard-message renderer (the temp-voice board reuses `announce-design`).
- One-function folders merged: access, interaction, streak, registration, decay, XP level math and rules, libs/utils.

**Left for later (not done here):**
- ~~Move the `t()` + messages.json strings (~90 calls) to `L()`.~~ Done: `t()`, `translate.ts` and `messages.json` are gone; every text uses `L()`.
- Merge the shared parts of `/jail` and `/mute`.
- One placeholder filler for welcome/invites/level-up.
- Share the two canvas card renderers.
- One generic Redis stream helper for audit/copy streams.
- Merge the combo feature's ~25 files.
- `findOrCreate` races.
- `core/points` left as is: it conflicts with open PR #26, which edits `staff-api/points.ts`.

**Deploy order (needs the owner's go-ahead, on the server):**
1. Stop and remove `robtic-system-standby` **first**: the new Gateway no longer takes the Redis lock, so an old standby would log in next to it.
2. Deploy as usual (compose CLI pull + up for the robtic-bots stack, not Portainer "update").
3. Stop and remove `robtic-system-worker-2` and `robtic-invites-api`.

PR #26 changes the same comment block in `portainer-robtic-bots.yml`: a small conflict for whichever merges second.
