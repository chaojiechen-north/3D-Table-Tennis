import { BallState } from "../engine/BallState";
import { TableSpec } from "../engine/Specs";
import { Vec3 } from "../engine/math/Vec3";
import { RacketPose } from "./control/RacketPose";
import { RacketAgent } from "./RacketAgent";

/**
 * A far-end racket that never plays the ball: the training partner of the tutorial (owner, Dec
 * 2026: "put limitations on it"), so each serve or return the player makes ends on its own landing
 * and is judged at once, a good one as a point the far end failed to return. It stands well off to
 * the side of the far end, out of any ball's way, and does not move.
 */
export class Bystander implements RacketAgent {
    /** TUNED: beside the far end, clear of the table's width by about 0.6 m, so no landed ball meets it. */
    static readonly StandsAt = new Vec3(-(TableSpec.HalfWidth + 0.6), 0.1, -(TableSpec.HalfLength + 0.4));

    private readonly Still = new RacketPose(Bystander.StandsAt, new Vec3(0, 0, 1), Math.PI / 4);

    Follow(_Ball: BallState, _Seconds: number): void { /* it never plays the ball */ }

    Pose(): RacketPose { return this.Still; }
}
