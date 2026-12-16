import { Vec3 } from "./math/Vec3";
import { BallSpec } from "./Specs";

/** What acts on the ball in flight: gravity, air drag, and the Magnus lift of a spinning ball. */
export const Gravity = new Vec3(0, -9.81, 0);

/** kg/m3: air at sea level and about 20 C. */
export const Density = 1.20;

/** A smooth sphere at the ball's Reynolds numbers (about 10^4 to 5x10^4) sits near 0.4 to 0.5. TUNED within that. */
export const DragCoefficient = 0.5;

/**
 * The lift coefficient follows the spin parameter r*w/v (the simplest model that grows with
 * spin and falls with speed) up to this ceiling. A simple model, TUNED later against play.
 */
export const MaxLiftCoefficient = 0.5;

/**
 * Spin lost per metre of flight: dw/dt = -k w |v|, so it falls with distance flown (James and
 * Haake, Engineering of Sport 7, 2008). As the earlier version of the game had it, TUNED: 1/240
 * gives the measured 5% a second at a typical 12 m/s rally speed.
 */
export const SpinDecayPerMetre = 1.0 / 240.0;

/**
 * m/s: the hall's air is not quite still. A ventilated hall keeps a slow draught; ASHRAE 55
 * calls air under 0.2 m/s still, and this is a touch more, felt as a faint breeze, blowing
 * across the table from the near player's left to their right (+x). TUNED to be small: it drifts
 * a 10 m/s drive about 1.5 cm sideways over the table (TheDraughtDriftsADriveOnlySlightly), a
 * slow, high ball a little more.
 */
export const Draught = new Vec3(0.3, 0, 0);

/** No wind at all: the air of the closed-form drag and lift laws. */
export const StillAir = Vec3.Zero;

const HalfRhoA = 0.5 * Density * BallSpec.CrossSection;

/**
 * The ball's acceleration at Velocity with Spin, in air moving at Wind. Drag and lift both act on
 * the ball's speed through the air, not over the floor. Spin's own slow decay is Flight's, by
 * SpinDecayPerMetre.
 */
export function Acceleration(Velocity: Vec3, Spin: Vec3, Wind: Vec3 = Draught): Vec3 {
    const Through = Velocity.Minus(Wind);
    const Speed = Through.Length();
    const Drag = Through.Scale(-HalfRhoA * DragCoefficient * Speed);
    // Lift = 1/2 rho A v^2 C_L along (w x v), with C_L = r w / v: that is 1/2 rho A r (w x v).
    let Lift = Spin.Cross(Through).Scale(HalfRhoA * BallSpec.Radius);
    const Ceiling = HalfRhoA * MaxLiftCoefficient * Speed * Speed;
    const LiftSize = Lift.Length();
    if (LiftSize > Ceiling) Lift = Lift.Scale(Ceiling / LiftSize);
    return Gravity.Plus(Drag.Plus(Lift).Scale(1 / BallSpec.Mass));
}

export const Air = { Gravity, Density, DragCoefficient, MaxLiftCoefficient, SpinDecayPerMetre, Draught, StillAir, Acceleration } as const;
