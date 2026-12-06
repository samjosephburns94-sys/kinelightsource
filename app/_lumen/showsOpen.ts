/**
 * Shows always opens on the running order. A link that means "open this piece in Shows" (Media › Open in Shows) asks
 * for the piece here just before it goes there, and the Shows page picks it up once.
 */
let wanted: number | null = null;
/** Ask Shows to open on this piece the next time it's shown. */
export function askForPiece(id: number) { wanted = id; }
/** The piece that was asked for, if any (it stays asked for until `clearAsked`). */
export function askedPiece(): number | null { return wanted; }
export function clearAsked() { wanted = null; }
