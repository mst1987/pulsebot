// The colour tones of the normalized award reasons (server: utils/lootReasons.js).

// Tones the stylesheet knows (.rbadge-*, --reason-*). Anything else falls back to
// the neutral badge rather than rendering an unstyled chip.
export const REASON_TONES = new Set([
    "bis", "mainspec", "upgrade", "minor", "offspec", "pvp", "greed", "disenchant", "bank", "other",
]);

/** The token a reason tone is drawn in — for a bar segment rather than a badge. */
export function reasonColor(tone?: string): string {
    return tone && REASON_TONES.has(tone) && tone !== "other" ? `var(--reason-${tone})` : "var(--muted)";
}
