/**
 * What the host is doing, for effects slow to work out: while `adjusting` (a value being dragged in an editor),
 * such an effect may give a quick draft instead, and say so in `drafted`; a stack step that gave one is worked out
 * again once adjusting ends, even if nothing else changed. An effect marked `onRelease`, or one that took longer
 * than `SLOW` the last time, gives its last result while its own values are dragged: it is worked out on release.
 */
/** Milliseconds a step may take and still follow the pointer. */
export const SLOW = 60;
export const interaction = { adjusting: false, drafted: false };
