import { KeyAction, KeyBindings } from "./KeyBindings";

/**
 * The racket-face keys: each tap of W turns the face a few degrees down, S up, A right and D left
 * (README, Controls), a held key keeps turning it, and Q sets it level again. The opposite key turns
 * it back. The keys are the player's bindings (KeyBindings), W A S D and Q until they change them.
 * Input only; the follower owns the face.
 */
export type FaceTap = { Up: number; Right: number } | "Reset";

export class FaceKeys {
    private static readonly Taps: Partial<Record<KeyAction, FaceTap>> = {
        TiltDown: { Up: -1, Right: 0 },
        TiltUp: { Up: 1, Right: 0 },
        TiltRight: { Up: 0, Right: 1 },
        TiltLeft: { Up: 0, Right: -1 },
        Level: "Reset",
    };

    private static readonly Unchanged = new KeyBindings(null);

    /** What a tap of the key does to the face under Keys (the defaults if none), or null if it is not a face key. */
    static Tap(Code: string, Keys: KeyBindings = FaceKeys.Unchanged): FaceTap | null {
        const Action = Keys.ActionOf(Code);
        return Action === null ? null : FaceKeys.Taps[Action] ?? null;
    }
}
