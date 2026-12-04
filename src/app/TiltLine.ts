import { CursorFollower } from "../game/control/CursorFollower";

/**
 * The tapped face tilt as the HUD shows it: a bar of TiltSteps cells per axis, filled one cell per
 * step, named by the way the face turns (A right, D left, S up, W down).
 */
export const TiltLine = {
    Describe(Up: number, Right: number): string {
        const Parts = [TiltLine.Axis(Right, "right", "left"), TiltLine.Axis(Up, "up", "down")].filter(Each => Each !== "");
        return Parts.length === 0 ? "TILT   level" : "TILT   " + Parts.join("   ·   ") + "   ·   Q levels";
    },

    /** One axis's bar, or "" when it is level. */
    Axis(Tilt: number, Positive: string, Negative: string): string {
        const All = CursorFollower.TiltSteps;
        const Steps = Math.min(All, Math.round(Math.abs(Tilt) * All));
        if (Steps === 0) return "";
        return `${Tilt > 0 ? Positive : Negative} ${"■".repeat(Steps)}${"□".repeat(All - Steps)} ${Steps}/${All}`;
    },
};
