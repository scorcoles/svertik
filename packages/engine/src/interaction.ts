/**
 * What the host is doing, for effects slow to work out: while `adjusting` (a value being dragged in an editor),
 * such an effect may give a quick draft instead, and say so in `drafted`; a stack step that gave one is worked out
 * again once adjusting ends, even if nothing else changed.
 */
export const interaction = { adjusting: false, drafted: false };
