import { RacketSpec, TableSpec } from "../../engine/Specs";
import { Clamp, ToDegrees, ToRadians } from "../../engine/math/Numeric";
import { Vec3 } from "../../engine/math/Vec3";
import { PlayerGrip } from "./PlayerGrip";
import { RacketPose } from "./RacketPose";
import { ReachEnvelope } from "./ReachEnvelope";
import { Swing } from "./Swing";

/**
 * The player's racket: carried toward the cursor's aim, its face tilted by the tapped face keys, its
 * hold rolled to suit the reach, and lifted when the rally asks. It takes no ball: the cursor owns
 * where it goes across and along the table, and only the rally's lift (LiftToward) moves it up and
 * down. Advanced once per physics step, never per frame.
 */
export class CursorFollower {
    /**
     * TUNED: the racket's top speed, m/s. Slow enough that it visibly travels to the cursor rather
     * than jumping there; a real swing reaches 17.8 m/s, so hitting may want more once it exists.
     */
    static readonly TrackSpeed = 6.0;

    /** Square to the table, facing the opponent: the untouched face from the default player camera. */
    static readonly Square = new Vec3(0, 0, -1);

    /**
     * The most the face tilts from square, degrees, in any direction: the owner's cap (Dec 2026,
     * "cap at 45"). Tilted on both axes at once, the face still turns no further than this.
     */
    static readonly MostTilt = 45;

    /**
     * A full tilt on one axis, as a lean against the forward 1: tan(MostTilt), so 1.0 at 45
     * degrees (raised from 31 at the player's request so the tilt reads clearly from the camera).
     */
    static readonly FaceTilt = Math.tan(ToRadians(CursorFollower.MostTilt));

    /**
     * TUNED: degrees one tap (or one repeat of a held key) turns the face, by default. The tilt is
     * smooth rather than 9 steps at the owner's request (Dec 2026, "1-3 degrees every so many ms");
     * the player can set it from 1 to 3 in the control settings.
     */
    static readonly TiltStepDegrees = 2;

    /** TUNED: reaches a new face angle in ~1/8 s; a snapped face would read as enormous spin. */
    private static readonly FaceTau = 0.04;

    /** TUNED: the aim help turns the face faster, so its last corrections before contact still arrive. */
    private static readonly AimTau = 0.01;

    /**
     * TUNED: the fastest the hand rolls the racket, radians per second. Changing sides over the
     * table (about 110 degrees) takes about a quarter of a second, seen as a turn, not a snap.
     */
    static readonly RollSpeed = ToRadians(450);

    /**
     * TUNED: the lift's top speed, m/s. Faster than a fed ball rises after its bounce (about
     * 2.5 m/s), so the racket keeps pace with it; the lift is part of the swing the ball meets.
     */
    static readonly LiftSpeed = 4.0;

    /**
     * The chop's cut (the owner, December 2026: "backspin requires the player irl to go down ...
     * when the player goes back on the ball after touching it, it makes it look like the racket is
     * going down and below it"). From the camera, a pull back toward the player looks like the
     * racket going down, which is what a real chop does: it cuts down under the ball. So while the
     * rally says a ball is about to reach the racket (Cutting), a pull back no longer carries the
     * racket back from the ball: the racket holds where it was, square to the ball, and the ball
     * meets the pull as a cut down across the face (Swing.Cut). Once the ball has left it follows
     * through, dropping CutDrop metres for each metre pulled, on below where the ball was, for
     * CutFollow. Anywhere else a pull back is a step back, as ever.
     */
    static readonly CutDrop = 1.0;

    /** TUNED: s the cut goes on dropping after the rally stops asking for it, the follow-through. */
    static readonly CutFollow = 0.25;

    /**
     * TUNED: the lowest the cut takes the racket's centre, m, behind the table: chops are played
     * low, often below the table's height. Over the table it goes no lower than a blade's radius
     * above the surface, so it never passes into it.
     */
    static readonly CutLowest = -0.25;

    private TargetAt: Vec3;
    private Centre: Vec3;
    private Normal: Vec3 = CursorFollower.Square;
    private LiftTo: number = ReachEnvelope.HitY;

    /** While serving: the nearest to the net the racket may come, m along Z; null leaves the whole reach envelope. */
    private LeastZ: number | null = null;

    /** The racket's velocity, smoothed over Swing.Smoothing, m/s. */
    private MovingNow: Vec3 = Vec3.Zero;

    /**
     * TUNED (the owner, December 2026: chops "too hard to do", "increase the touch times by 2x"):
     * how long a pull back is remembered, s, twice the time the swing itself is read over
     * (Swing.Smoothing). A chop's pull must otherwise be under way at the very moment the ball is
     * met, and a pull begun a few centimetres early carries the racket away from it; remembered, a
     * flick back that has just ended still chops the ball that then meets the racket.
     */
    static readonly ChopMemory = 2 * Swing.Smoothing;

    /** The lift's height for the racket, m (the cut drops the racket below it), and how far the cut has dropped it, m. */
    private Lifted: number;
    private Dropped = 0;

    /** The cut's drop rate, smoothed as the motion is, m/s down. */
    private CutRate = 0;

    /**
     * TUNED (the owner, December 2026: "make it easier to chop"): the time constant a cut's pull is
     * read over, s, half the swing's (Swing.Smoothing), so a pull begun just as the ball arrives
     * registers in time. The racket holds still while cutting, so there is no carried motion to steady.
     */
    static readonly PullSmoothing = Swing.Smoothing / 2;

    /** How far the cursor is pulled back from where the cut began, m, and how fast, smoothed, m/s. */
    private PulledBack = 0;
    private PullRate = 0;

    /** Whether the rally asks for the cut now, and the follow-through left once it stops, s. */
    private CutOpen = false;
    private Following = 0;

    /** Where the racket was across the table when the cut began; null when it is not cutting. */
    private CutFrom: Vec3 | null = null;

    /** The strongest pull back of the last ChopMemory, m/s (toward the player, along the way they face), and how long ago it was. */
    private Pulled = 0;
    private PulledAge = 0;

    /** The aim help's face and how far the untouched face turns to it; null when it is not helping. */
    private Aimed: Vec3 | null = null;
    private AimStrength = 0;
    private UpTilt = 0;
    private RightTiltNow = 0;
    private Roll: number;

    /** Where the player stands and the way they face (horizontal, unit); until told, on the centre line facing the opponent. */
    private Body: Vec3 = Vec3.Zero;
    private Facing: Vec3 = CursorFollower.Square;

    constructor(RestingAt: Vec3) {
        this.TargetAt = this.Centre = ReachEnvelope.Clamp(RestingAt);
        this.Lifted = this.Centre.Y;
        this.Roll = PlayerGrip.Lean(this.Centre, this.Body, this.Facing);
    }

    /**
     * Footwork is the camera: the player stands at BodyAt looking along Looking. The untouched face
     * points the way they look, and the hold leans from their line. Only Looking's horizontal part
     * counts; a look straight down keeps the last facing.
     */
    SetStance(BodyAt: Vec3 | null, Looking: Vec3 | null): void {
        if (BodyAt == null || Looking == null || !BodyAt.IsFinite() || !Looking.IsFinite()) return;
        const Level = new Vec3(Looking.X, 0, Looking.Z).Normalized();
        if (Level.IsZero()) return;
        this.Body = BodyAt;
        this.Facing = Level;
    }

    /** The way the player faces, level and unit: the camera's look across the table. */
    Looking(): Vec3 { return this.Facing; }

    /** Where the cursor points; held to the reach envelope here, so no caller can forget to. */
    AimAt(Point: Vec3 | null): void {
        this.TargetAt = ReachEnvelope.Clamp(Point);
    }

    /**
     * The height the racket rises toward, held between its resting HitY and HighestLift, so the
     * lift only ever adds reach. HitY (or anything below it) lets the racket settle back to rest.
     */
    LiftToward(Height: number): void {
        this.LiftTo = Number.isFinite(Height) ? Clamp(Height, ReachEnvelope.HitY, ReachEnvelope.HighestLift) : ReachEnvelope.HitY;
    }

    /**
     * Whether a ball is about to reach the racket, so that a pull back cuts down rather than steps
     * back (CutDrop). Asked each step by the rally; once it stops, the cut follows through for
     * CutFollow before the racket goes back to the cursor.
     */
    Cutting(On: boolean): void {
        if (this.CutOpen && !On) this.Following = CursorFollower.CutFollow;
        this.CutOpen = On;
    }

    /** True while the racket is cutting down (a pull back taken as a chop's cut). */
    IsCutting(): boolean { return this.CutFrom !== null; }

    /**
     * Holds the racket no nearer the net than Z (null lets it go again), whatever the cursor
     * points at: the rally keeps a server behind their end line while the ball is in their hand.
     */
    HoldBehind(Z: number | null): void { this.LeastZ = Z !== null && Number.isFinite(Z) ? Z : null; }

    /**
     * The face's tilt as leans, each axis in [-1, 1] of a full FaceTilt: Up +1 turns the face up
     * (open), -1 down (closed); Right +1 turns it toward the player's right, -1 left, both relative
     * to the way the player faces. Leaning both ways at once is held to MostTilt in all: the pair is
     * scaled back onto that limit, keeping its direction.
     */
    SetFaceTilt(Up: number, Right: number): void {
        const U = Clamp(Up, -1, 1), R = Clamp(Right, -1, 1);
        const Lean = Math.hypot(U, R);
        const Scale = Lean > 1 ? 1 / Lean : 1;
        this.UpTilt = U * Scale;
        this.RightTiltNow = R * Scale;
    }

    /**
     * One tap of the face keys: Up and Right (each -1, 0 or +1) turn the face Degrees further that
     * way on that axis, smoothly rather than in fixed steps (owner, Dec 2026), and an opposite tap
     * turns it back. Each axis stops at MostTilt, and the two together are held to it by
     * SetFaceTilt. The tilt stays until ResetTilt.
     */
    NudgeTilt(Up: number, Right: number, Degrees: number = CursorFollower.TiltStepDegrees): void {
        const Turned = (Lean: number, Way: number) => {
            const Angle = Clamp(CursorFollower.AngleOf(Lean) + Math.sign(Way) * Degrees, -CursorFollower.MostTilt, CursorFollower.MostTilt);
            return Math.tan(ToRadians(Angle)) / CursorFollower.FaceTilt;
        };
        this.SetFaceTilt(Turned(this.UpTilt, Up), Turned(this.RightTiltNow, Right));
    }

    /** The tilt back to level: after the player's hit, and on the reset key. */
    ResetTilt(): void { this.SetFaceTilt(0, 0); }

    /** The W/S tilt, -1 (down) to 1 (up). */
    UpTiltNow(): number { return this.UpTilt; }

    /**
     * The tilt in degrees: Up (negative down) and Right (negative left) on each axis, and Total,
     * how far the face turns from square in all, never more than MostTilt.
     */
    TiltDegrees(): { Up: number; Right: number; Total: number } {
        return {
            Up: CursorFollower.AngleOf(this.UpTilt),
            Right: CursorFollower.AngleOf(this.RightTiltNow),
            Total: CursorFollower.AngleOf(Math.hypot(this.UpTilt, this.RightTiltNow)),
        };
    }

    /** A lean's angle from square, degrees. */
    private static AngleOf(Lean: number): number { return ToDegrees(Math.atan(Lean * CursorFollower.FaceTilt)); }

    /**
     * Carry the racket across toward the aim at TrackSpeed and up or down toward the lift at
     * LiftSpeed, ease the face toward the held tilt, and roll the hold toward the one that suits
     * where the racket now is, at no more than RollSpeed.
     */
    Advance(Seconds: number): void {
        let Toward = this.LeastZ === null || this.TargetAt.Z >= this.LeastZ ? this.TargetAt : new Vec3(this.TargetAt.X, this.TargetAt.Y, this.LeastZ);

        // The cut: while a ball is about to arrive (and through the follow-through), a pull back
        // from where the cut began holds the racket at that depth and drops it instead.
        if (!this.CutOpen) this.Following = Math.max(0, this.Following - Seconds);
        const Window = this.CutOpen || this.Following > 0;
        if (!Window) this.CutFrom = null;
        else if (this.CutFrom === null && Toward.Minus(this.Centre).Dot(this.Facing) < 0) this.CutFrom = this.Centre;
        let DropTo = 0;
        const PulledWas = this.PulledBack;
        this.PulledBack = 0;
        if (this.CutFrom !== null) {
            this.PulledBack = Math.max(0, -Toward.Minus(this.CutFrom).Dot(this.Facing));
            Toward = Toward.PlusScaled(this.Facing, this.PulledBack);
            // Held at the ball while it comes; down and below once it has gone (the follow-through).
            if (!this.CutOpen) DropTo = this.PulledBack * CursorFollower.CutDrop;
        }

        const Across = new Vec3(this.Centre.X, this.TargetAt.Y, this.Centre.Z).MovedToward(new Vec3(Toward.X, this.TargetAt.Y, Toward.Z), CursorFollower.TrackSpeed * Seconds);
        this.Lifted += Clamp(this.LiftTo - this.Lifted, -CursorFollower.LiftSpeed * Seconds, CursorFollower.LiftSpeed * Seconds);
        const OverTable = Across.Z < TableSpec.HalfLength + RacketSpec.BladeRadius;
        const Lowest = OverTable ? RacketSpec.BladeRadius : CursorFollower.CutLowest;
        const DroppedWas = this.Dropped;
        this.Dropped += Clamp(Math.min(DropTo, this.Lifted - Lowest) - this.Dropped, -CursorFollower.TrackSpeed * Seconds, CursorFollower.TrackSpeed * Seconds);
        this.Dropped = Math.max(0, this.Dropped);
        const Was = this.Centre;
        this.Centre = new Vec3(Across.X, this.Lifted - this.Dropped, Across.Z);
        if (Seconds > 0) {
            const Smooth = 1 - Math.exp(-Seconds / Swing.Smoothing);
            this.MovingNow = Vec3.Lerp(this.MovingNow, this.Centre.Minus(Was).Scale(1 / Seconds), Smooth);
            this.CutRate += ((this.Dropped - DroppedWas) / Seconds - this.CutRate) * Smooth;
            this.PullRate += ((this.CutFrom === null ? 0 : (this.PulledBack - PulledWas) / Seconds) - this.PullRate) * (1 - Math.exp(-Seconds / CursorFollower.PullSmoothing));
        }
        const Pull = Math.max(0, -this.Gesture().Dot(this.Facing));
        if (Pull >= this.Pulled || this.PulledAge >= CursorFollower.ChopMemory) { this.Pulled = Pull; this.PulledAge = 0; }
        else this.PulledAge += Seconds;
        const Right = this.Facing.Cross(Vec3.Up).Normalized();
        const Base = this.Aimed === null ? this.Facing : Vec3.Lerp(this.Facing, this.Aimed, this.AimStrength).Normalized();
        const Desired = Base.PlusScaled(Right, this.RightTiltNow * CursorFollower.FaceTilt)
                            .PlusScaled(Vec3.Up, this.UpTilt * CursorFollower.FaceTilt).Normalized();
        const Easing = 1 - Math.exp(-Seconds / (this.Aimed === null ? CursorFollower.FaceTau : CursorFollower.AimTau));
        this.Normal = Vec3.Lerp(this.Normal, Desired, Easing).Normalized();
        const Turn = PlayerGrip.Lean(this.Centre, this.Body, this.Facing) - this.Roll;
        this.Roll += Clamp(Turn, -CursorFollower.RollSpeed * Seconds, CursorFollower.RollSpeed * Seconds);
    }

    Pose(): RacketPose { return new RacketPose(this.Centre, this.Normal, this.Roll); }

    /**
     * The aim help's face: the untouched face turns toward Normal by Strength (0 to 1), and the
     * face keys still tilt it from there. A null Normal, or no strength, gives the face back.
     */
    AimFace(Normal: Vec3 | null, Strength: number): void {
        const Off = Normal === null || !Normal.IsFinite() || !(Strength > 0);
        this.Aimed = Off ? null : Normal.Normalized();
        this.AimStrength = Off ? 0 : Clamp(Strength, 0, 1);
    }

    /** Where the cursor has the racket heading, on the hitting plane. */
    Target(): Vec3 { return this.TargetAt; }

    /** The tapped A/D tilt, -1 (left) to 1 (right): where the player is aiming, for ShotAssist. */
    RightTilt(): number { return this.RightTiltNow; }

    /** The racket's velocity as smoothed for its swing, m/s, unread. */
    Moving(): Vec3 { return this.MovingNow; }

    /**
     * The racket's motion as a stroke: its smoothed velocity, but while it is not pushing forward,
     * pulled back as hard as it was in the last ChopMemory, so a chop's flick that has just ended
     * still cuts the ball (ShotAssist and Swing read the pull as the chop's cut).
     */
    Stroke(): Vec3 {
        const Gesture = this.Gesture();
        const Forward = Gesture.Dot(this.Facing);
        if (Forward > 0 || this.Pulled <= -Forward) return Gesture;
        return Gesture.PlusScaled(this.Facing, -this.Pulled - Forward);
    }

    /**
     * The racket's motion as the player made it: its smoothed velocity, with the pull the cut
     * holds back (or turns into its drop) read as the pull back it is. Swing and ShotAssist read a
     * pull back as a chop's cut (Swing.Cut), so the drop is not counted again.
     */
    private Gesture(): Vec3 {
        return this.MovingNow.PlusScaled(Vec3.Up, this.CutRate).PlusScaled(this.Facing, -this.PullRate);
    }

    /** The velocity a ball meets on this racket: its stroke, read by Swing. */
    SwingVelocity(): Vec3 { return Swing.Read(this.Stroke(), this.Facing); }
}
