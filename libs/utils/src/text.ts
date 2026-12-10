import { EMOJI_REGEX, FIRST_CHAR_ALNUM_REGEX } from "@constants";

export function normalizeElongated(text: string): string {
    return text.replace(/(.)\1{2,}/g, "$1$1");
}

/** Minimum-length, non-emoji-only gate shared by message-driven engagement features (streaks, combos, etc). */
export function isAcceptableMessage(content: string, minLength: number): boolean {
    const trimmed = content.trim();
    if (trimmed.length < minLength) return false;
    if (isEmojiOnly(trimmed)) return false;
    return true;
}

export function isEmojiOnly(content: string): boolean {
    return content.replace(EMOJI_REGEX, "").trim().length === 0;
}

/** Attachment/embed-only messages (e.g. screenshots) count as commands so callers leave them alone. */
export function looksLikeCommand(content: string): boolean {
    const trimmed = content.trim();
    if (!trimmed) return true;
    return !FIRST_CHAR_ALNUM_REGEX.test(trimmed);
}
