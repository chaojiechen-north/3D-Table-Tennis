import { CursorFollower } from "../game/control/CursorFollower";

/**
 * The face's tilt as the HUD shows it: how far it turns from square out of the most it may
 * (owner, Dec 2026: "just put the angle / 45"), then each axis's part, named by the way the face
 * turns (A right, D left, S up, W down). Whole degrees; under half a degree reads as level.
 */
export const TiltLine = {
    Describe(Tilt: { Up: number; Right: number; Total: number }): string {
        const Total = Math.round(Tilt.Total);
        if (Total === 0) return "TILT   level";
        const Parts = [TiltLine.Axis(Tilt.Right, "right", "left"), TiltLine.Axis(Tilt.Up, "up", "down")].filter(Each => Each !== "");
        return `TILT   ${Total}°/${CursorFollower.MostTilt}°   ·   ${Parts.join("  ")}   ·   Q levels`;
    },

    /** One axis's part, e.g. "right 20°", or "" when it rounds to level. */
    Axis(Degrees: number, Positive: string, Negative: string): string {
        const Whole = Math.round(Math.abs(Degrees));
        return Whole === 0 ? "" : `${Degrees > 0 ? Positive : Negative} ${Whole}°`;
    },
};
