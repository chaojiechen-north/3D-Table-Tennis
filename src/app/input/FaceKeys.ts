/**
 * The racket-face keys, tapped rather than held: each tap of W turns the face one step down, S up,
 * A right and D left (README, Controls), and Q sets it level again. A tap of the opposite key takes
 * a step back. Input only; the follower counts the steps and owns the face. Keys are
 * KeyboardEvent.code values, so they sit in the same place on any keyboard layout.
 */
export type FaceTap = { Up: number; Right: number } | "Reset";

export class FaceKeys {
    private static readonly Taps: Record<string, FaceTap> = {
        KeyW: { Up: -1, Right: 0 },
        KeyS: { Up: 1, Right: 0 },
        // Right is reversed from the usual at the owner's request: A turns the face right.
        KeyA: { Up: 0, Right: 1 },
        KeyD: { Up: 0, Right: -1 },
        KeyQ: "Reset",
    };

    /** What a tap of the key does to the face, or null if it is not a face key. */
    static Tap(Code: string): FaceTap | null { return FaceKeys.Taps[Code] ?? null; }
}
