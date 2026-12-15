import type { TextChannel } from "../../api";

/**
 * A category name without the frame and ornament characters servers put around
 * it (box-drawing corners, dots, arrows, emoji): only from the first to the last
 * letter or digit. A name of ornaments only stays as it is.
 */
export function categoryLabel(name: string): string {
    const plain = name.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    return plain || name.trim();
}

/**
 * The channels in their Discord categories, in the order the bot lists them;
 * channels without a category come first. The picker shows the category as an
 * optgroup heading instead of a suffix on every option; the channel names stay
 * as Discord sends them.
 */
export function channelGroups(channels: TextChannel[]): [string, TextChannel[]][] {
    const groups = new Map<string, TextChannel[]>([["", []]]);
    for (const c of channels) {
        const key = c.category || "";
        groups.set(key, [...(groups.get(key) || []), c]);
    }
    return [...groups.entries()].filter(([, list]) => list.length);
}
