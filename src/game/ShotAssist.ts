import { BallState } from "../engine/BallState";
import { Contact } from "../engine/Contact";
import { Flight } from "../engine/Flight";
import { LaunchSolver } from "../engine/LaunchSolver";
import { BallSpec, NetSpec, RacketSpec, TableSpec } from "../engine/Specs";
import { SpinVector } from "../engine/SpinVector";
import { Surface } from "../engine/Surface";
import { Clamp, ToDegrees, ToRadians } from "../engine/math/Numeric";
import { Vec3 } from "../engine/math/Vec3";
import { RacketPose } from "./control/RacketPose";
import { Swing } from "./control/Swing";

/**
 * The last shot: the heading aimed for and the contact's own, degrees right of straight, its pace,
 * m/s, how cleanly it was struck (0 to 1), and how hard it was chopped (Swing.Cut, m/s; 0 for a push).
 */
export interface Shot {
    readonly AimedDegrees: number;
    readonly PhysicalDegrees: number;
    readonly Pace: number;
    readonly Clean: number;
    readonly Cut: number;
}

/**
 * The player's shot direction and power: the parts of the earlier version's ShotAssist the owner
 * kept. The direction is the way the racket is swung through the ball (SwipeHeading), in full,
 * plus KeyAim for a held A or D, as the owner asked (December 2026, after recordings where a
 * serve swung to the left flew right): the swing always decides it, however cleanly the ball is
 * met and whichever way the face looks. The camera counts only through how the mouse moves the
 * racket across the table, so from a corner view a swing up the screen goes corner to corner.
 * The power follows how fast the racket is pushed
 * forward: the ball leaves at a pace read from that push, on the arc that would land a ball of
 * RefPace mid-court, so a harder push flies faster and longer and too hard a one goes past the end
 * line, while too soft a one drops short or into the net. The spin is the contact's own, brushed
 * by the swipe scaled up to a real racket's (SwipeSpin). The earlier version's target box,
 * landing search and rescue are gone: nothing makes a shot land. The ball leaves along the aimed
 * line and its sidespin bends it off that line, as the owner asked to see. As there, a ball met
 * near the rim keeps more of the raw contact.
 */
export class ShotAssist {
    /**
     * TUNED: the pace of a ball leaving a still racket, m/s, and what each m/s of forward push
     * adds. A 3 m/s push makes RefPace; the racket's full 6 m/s goes long.
     */
    static readonly PaceAtRest = 4.7;
    static readonly PacePerPush = 0.78;

    /**
     * TUNED: the mid-court arc clears the net by at least this much, m; a flatter one is raised,
     * still landing mid-court, since the flat arc LaunchSolver finds for a floating ball clips the tape.
     */
    private static readonly NetMargin = 0.05;

    /**
     * TUNED (the owner, December 2026: "I expected it to go high but it's not"): how much higher
     * over the net a chop's arc clears it, m, for the most cut (Swing.MostForward), in proportion
     * below that. A chop is struck down under a falling ball with an open face and sails back high,
     * slow and floating on its backspin, as coaches teach it; the mid-court arc alone skims the tape.
     * Landing where it would, a higher arc comes down slower: an ordinary 2 m/s pull's chop crosses
     * some 35 cm over the tape.
     */
    static readonly ChopFloat = 0.4;

    /**
     * TUNED (the owner, December 2026: "if the opponent applies backspin, I need to hit the ball
     * considering that it's backspin"): the share, 0 to 1, of the contact's own lift or drop that the
     * arc keeps (Kick). Off a level face, incoming backspin slides the face up and the rubber's grip
     * throws the ball down, about 14 degrees for 20 rev/s; topspin throws it up as much. The player
     * answers as players do, opening the face (S) against backspin and closing it (W) against
     * topspin. The arc keeps 0.3 of the spin's kick and half the face's, so 30 rev/s of backspin
     * fed at 5 m/s nets off a level face and lands off a face opened about 18 degrees.
     */
    static readonly SpinKickShare = 0.3;

    /** TUNED: the share, 0 to 1, of the face's own lift (open) or drop (closed) the arc keeps. */
    static readonly FaceKickShare = 0.5;

    /**
     * TUNED: the cut, m/s (Swing.Cut), that answers incoming backspin in full, as a push answers a
     * push; a lighter cut answers that share of it. Topspin's lift is not answered by a chop.
     */
    static readonly ChopAnswers = 1.0;

    /**
     * Measured: the topspin, rev/s, a ball sent with none picks up off the table and still carries
     * as it is met (12 to 16 rev/s, for feeds of 5.5 to 9 m/s). The arc was tuned against such balls,
     * so this much spin kicks nothing.
     */
    static readonly PlainTopRevs = 14;

    /** A raised arc rises by at most this much more, m/s, found to within 4/2^Halvings by halving; its forward speed likewise, up to FastestAcross. */
    private static readonly MostRaise = 4;
    private static readonly FastestAcross = 25;
    private static readonly Halvings = 12;
    private static readonly AcrossHalvings = 20;

    /**
     * TUNED: a serve's forward speed off a still racket, m/s, and what each m/s of forward push
     * adds. A serve bounces on the server's own court first, so it wants less pace than a rally
     * stroke: an ordinary 3 m/s push lands mid-court, a soft one meets the net and the racket's
     * full 6 m/s goes long.
     */
    static readonly ServePaceAtRest = 4.0;
    static readonly ServePacePerPush = 0.68;

    /**
     * TUNED: how much of a chop's cut (Swing.Cut, a pull back, m/s) counts as push for its pace. A
     * real chop sends the ball back deep, carried by the racket's cut down and through it; a still
     * racket's pace alone drops it into the net from behind the end line. At 2.0 an ordinary 2 m/s
     * pull (a 1.5 m/s cut) leaves at about RefPace and lands mid-court like an ordinary push; the
     * cut levels off at Swing.MostForward, so even a full pull lands only a little deeper.
     */
    static readonly ChopCarry = 2.0;

    /**
     * TUNED: degrees of heading a fully held A or D adds to the swing's. The owner (December 2026):
     * the mouse should weigh more than the face's tilt in where the ball goes, "lower the tilt
     * impact on ball direction by like .1": a tenth off the earlier 20.
     */
    static readonly KeyAim = 18;

    /**
     * TUNED: the least forward push the swing's heading is read against, m/s. The shot heads the
     * way the racket travels, atan(sideways / forward); a racket barely pushed forward would turn
     * any sideways drift into a right angle, so the forward part counts as at least this.
     */
    static readonly LeastPush = 1.0;

    /** TUNED: the pace, m/s, whose arc lands mid-court; a faster ball on the same arc carries further. */
    static readonly RefPace = 7.1;

    /** Mid-court: where a RefPace ball lands, as a fraction of the computer's half from the net. */
    private static readonly RefDepthFrac = 0.62;


    /**
     * TUNED: how many times the racket's sideways motion the contact is brushed by. A mouse swipe
     * moves the racket at 1 to 4 m/s, a real stroke's racket at 10 m/s and more, so the brush is
     * scaled up to a real one's: a firm 2 m/s swipe then spins the ball about 40 rev/s, as
     * world-class serves average 40 to 50 (Yoshida et al., 1000 fps, 2009 World Championships).
     */
    static readonly SwipeSpin = 2.5;

    /**
     * TUNED (the owner, December 2026: "the more perpendicular the racket is to the ball ... the
     * more spin"): how much more the brush counts for a swipe straight across the face than for one
     * straight into it (Graze). A 45 degree swipe gets about 1.4 times the brush, a sideways one 1.6.
     */
    static readonly GrazeBoost = 0.6;

    /**
     * TUNED (the owner, December 2026: "increase the contact time for the spins"): how much longer
     * the player's rubber holds a brushed ball, as a multiple of the brush it turns into spin. The
     * contact already grips throughout (its friction limit is never reached), so a longer dwell is
     * more of the swipe carried into the ball: a firm 2 m/s swipe then spins it about 50 rev/s.
     */
    static readonly Dwell = 1.3;

    /**
     * TUNED (the owner, December 2026: "the sudden snap of the ball when it hits the table"): the
     * share of a stroke's sidespin whose axis lies back along the ball's flight (corkscrew), as a
     * real brushed sidespin's axis is tilted. About the flight line it bends nothing in the air,
     * but at the bounce its bottom slides across the table and the ball kicks sideways, the way it
     * already curves. About 0.5 tilts the axis some 27 degrees.
     */
    static readonly Corkscrew = 0.5;

    /**
     * The player's rubber as their brush is read for spin: Surface.Racket, but with a longer dwell
     * its tack keeps gripping a ball the swipe barely presses into it. TUNED: friction 2.0 for the
     * racket's 1.20, so a thin brush is not cut off by sliding before the Dwell's spin is reached
     * and still spins more than a thick one (AThinnerBrushSpinsTheBallMore).
     */
    private static readonly Tacky = new Surface(Surface.Racket.Restitution, 2.0, Surface.Racket.SpringBack, Surface.Racket.SpringBackFade, Surface.Racket.DrillDamping);

    /**
     * The most sidespin (and, on a serve, topspin) a swipe puts on the ball, rev/s: about the most
     * measured on elite junior serves, 83 rev/s (Yoshida et al.).
     */
    static readonly MaxSidespin = 80;

    /**
     * TUNED (the owner, December 2026: "too easy to spin ... make it harder to make it max spins"):
     * the spin a swipe gives in full, rev/s, about what world-class serves average (40 to 50 rev/s,
     * Yoshida et al.). Past it each further rev/s takes more swing (Hardening), levelling off
     * toward MaxSidespin, so only a near-full-speed swipe comes close to the most.
     */
    static readonly SpinKnee = 40;

    /** TUNED: how much more swing each rev/s past SpinKnee takes, at first, rising from there as the spin nears MaxSidespin. */
    static readonly Hardening = 2.5;

    /** Straight down the table toward the computer, and the player's right. */
    private static readonly Ahead = new Vec3(0, 0, -1);

    /** No aim heads further across than this, degrees. */
    static readonly MostAim = 45;

    /** TUNED (earlier version): the clean core as a fraction of blade radius, and the slope from it to the rim. */
    private static readonly QualityCore = 0.58;
    private static readonly QualityFalloff = 0.50;

    /**
     * TUNED (earlier version): from QualityPaceFrom m/s of incoming pace, over QualityPaceSpan,
     * the core shrinks by up to QualityPaceLoss, never below QualityCoreMin.
     */
    private static readonly QualityPaceFrom = 6.0;
    private static readonly QualityPaceSpan = 12.0;
    private static readonly QualityPaceLoss = 0.15;
    private static readonly QualityCoreMin = 0.26;

    /** TUNED (earlier version): the share of the aim even a rim hit keeps. */
    private static readonly AssistFloor = 0.35;

    /** TUNED (earlier version): trial flights step at 4x the game's step, well inside a centimetre of landing. */
    private static readonly TrialStep = 1.0 / 120;

    private LastShot: Shot | null = null;

    /** The last shot, or null before the first. */
    Last(): Shot | null { return this.LastShot; }

    /**
     * The ball leaving the player's racket. Incoming is the ball at the start of the step it was
     * struck in, Struck the engine's contact result, Racket the racket as it struck, Moving its
     * smoothed velocity (CursorFollower.Moving), m/s, and KeyTilt the held A/D, -1 (left) to 1. The
     * ball goes the way the racket swings (AimOf); the push along that way is the power. A ball
     * the contact sends back toward the player's own end is left as it is.
     */
    Shoot(Incoming: BallState, Struck: BallState, Racket: RacketPose, Moving: Vec3, KeyTilt: number): BallState {
        const Velocity = Struck.Velocity;
        if (Velocity.Z >= 0) return Struck;
        const Physical = ShotAssist.Heading(Velocity);
        const Aimed = ShotAssist.AimOf(Moving, KeyTilt);
        const Clean = ShotAssist.ContactQuality(Incoming, Struck.Position, Racket);
        const Steer = ShotAssist.AssistFloor + (1 - ShotAssist.AssistFloor) * Clean;
        // The swing always decides the direction, however the ball was met; Steer still blends the pace and spin.
        const Wanted = Aimed;

        // The power: the arc that lands a RefPace ball with this spin mid-court on the wanted line,
        // its rise kept and its forward speed scaled to the push's pace, so more pace carries further.
        const Way = ShotAssist.Along(Aimed);
        // The cut is read straight back from the face, as the spin is (Brush): a slide across while pulling is aim, not less cut.
        const Cut = Swing.Cut(Moving, ShotAssist.Along(ShotAssist.FaceHeading(Racket)));
        const Pace = ShotAssist.PaceAtRest + ShotAssist.PacePerPush * (ShotAssist.PushAlong(Moving, Way) + ShotAssist.ChopCarry * Cut);
        const Spun = Contact.Bounce(ShotAssist.Square(Incoming, ShotAssist.FaceHeading(Racket)), Racket.Normal, ShotAssist.Brush(Moving, ShotAssist.Along(ShotAssist.FaceHeading(Racket))), ShotAssist.Tacky).Spin;
        const Top = SpinVector.TopRevs(Velocity, Spun), Side = ShotAssist.Harder(SpinVector.SideRevs(Spun));
        const At = Struck.Position;
        const Depth = -ShotAssist.RefDepthFrac * TableSpec.HalfLength;
        const Target = new Vec3(At.X + Math.tan(ToRadians(Wanted)) * (At.Z - Depth), 0, Depth);
        const Margin = ShotAssist.NetMargin + ShotAssist.ChopFloat * Cut / Swing.MostForward;
        const Arc = ShotAssist.Arc(At, LaunchSolver.AtTarget(At, Target, ShotAssist.RefPace, Top, Side, ShotAssist.TrialStep).Velocity, Target, Top, Side, Margin);
        const Planned = ShotAssist.Raised(new Vec3(Arc.X, 0, Arc.Z).Scale(Pace / ShotAssist.RefPace).PlusScaled(Vec3.Up, Arc.Y),
                                          ShotAssist.Kick(Incoming, Racket, Moving));
        const Powered = new BallState(At, Vec3.Lerp(Velocity, Planned, Steer),
                                      Vec3.Lerp(Struck.Spin, ShotAssist.SpinOf(Planned, Top, Side), Steer));

        // Turned onto the wanted line and left there: its sidespin bends it off the line, as it should be seen to.
        const Result = ShotAssist.Turned(Powered, Wanted - ShotAssist.Heading(Powered.Velocity));
        this.LastShot = { AimedDegrees: Wanted, PhysicalDegrees: Physical, Pace: Result.Velocity.Length(), Clean, Cut };
        return Result;
    }

    /**
     * The ball leaving the player's racket as a service, read as Shoot reads a stroke: the
     * direction is the way the racket swings, the forward speed the push along it (ServePaceAtRest and
     * ServePacePerPush), and the spin is the contact's, brushed by the whole sideways motion. The
     * rise or fall is the contact's own: nothing here places a bounce. The Rally passes the result
     * to ServeAssist, which alone sees that the first bounce is on the server's court.
     */
    Serve(Incoming: BallState, Struck: BallState, Racket: RacketPose, Moving: Vec3, KeyTilt: number): BallState {
        const Velocity = Struck.Velocity;
        if (Velocity.Z >= 0) return Struck;
        const Physical = ShotAssist.Heading(Velocity);
        const Aimed = ShotAssist.AimOf(Moving, KeyTilt);
        const Clean = ShotAssist.ContactQuality(Incoming, Struck.Position, Racket);
        const Steer = ShotAssist.AssistFloor + (1 - ShotAssist.AssistFloor) * Clean;
        // The swing always decides the direction, however the ball was met; Steer still blends the pace and spin.
        const Wanted = Aimed;
        const Way = ShotAssist.Along(Aimed);
        const Pace = ShotAssist.ServePaceAtRest + ShotAssist.ServePacePerPush * ShotAssist.PushAlong(Moving, Way);
        const Spun = Contact.Bounce(ShotAssist.Square(Incoming, ShotAssist.FaceHeading(Racket)), Racket.Normal, ShotAssist.Brush(Moving, ShotAssist.Along(ShotAssist.FaceHeading(Racket))), ShotAssist.Tacky).Spin;
        // A falling ball caught on the blade's rim is brushed to a spin no swing gives; a serve's spin is held to the swipe's most.
        const Top = ShotAssist.Harder(SpinVector.TopRevs(Velocity, Spun));
        const Side = ShotAssist.Harder(SpinVector.SideRevs(Spun));
        const Planned = ShotAssist.Ahead.Scale(Pace).PlusScaled(Vec3.Up, Velocity.Y);
        const Powered = new BallState(Struck.Position, Vec3.Lerp(new Vec3(0, Velocity.Y, -Math.hypot(Velocity.X, Velocity.Z)), Planned, Steer),
                                      Vec3.Lerp(ShotAssist.Turned(Struck, -Physical).Spin, ShotAssist.SpinOf(Planned, Top, Side), Steer));
        const Result = ShotAssist.Turned(Powered, Wanted);
        this.LastShot = { AimedDegrees: Wanted, PhysicalDegrees: Physical, Pace: Result.Velocity.Length(), Clean, Cut: Swing.Cut(Moving, ShotAssist.Along(ShotAssist.FaceHeading(Racket))) };
        return Result;
    }

    /**
     * How much higher, radians, the contact itself throws the ball than it throws a plain one: the
     * incoming spin's kick off a level face (backspin down, topspin up), measured against a ball with
     * only PlainTopRevs of roll, kept at SpinKickShare and answered by a chop (ChopAnswers), plus
     * the face's pitch at FaceKickShare (open up, closed down). Zero for a plain ball met square, so the arc is as before; zero for any part
     * whose contact would not strike.
     */
    static Kick(Incoming: BallState, Racket: RacketPose, Moving: Vec3): number {
        const Level = new Vec3(Racket.Normal.X, 0, Racket.Normal.Z);
        if (Level.Length() < 1e-6) return 0;
        const Square = Level.Normalized(), Swung = Swing.Read(Moving, Square);
        const Launch = (Ball: BallState, Normal: Vec3): number | null => {
            const Out = Contact.Bounce(Ball, Normal, Swung, Surface.Racket);
            return Out === Ball ? null : ShotAssist.Elevation(Out.Velocity);
        };
        const Plain = new BallState(Incoming.Position, Incoming.Velocity, SpinVector.Of(Incoming.Velocity, ShotAssist.PlainTopRevs, 0));
        const Met = Launch(Incoming, Square), AsPlain = Launch(Plain, Square), Pitched = Launch(Incoming, Racket.Normal);
        // A chop meets backspin as a push meets a push: the cut under the ball answers the drop.
        const Drop = Met === null || AsPlain === null ? 0 : Met - AsPlain;
        const Spin = Drop < 0 ? Drop * Math.max(0, 1 - Swing.Cut(Moving, Square) / ShotAssist.ChopAnswers) : Drop;
        const Face = Met === null || Pitched === null ? 0 : Pitched - Met;
        return ShotAssist.SpinKickShare * Spin + ShotAssist.FaceKickShare * Face;
    }

    /** The angle of Velocity above the horizontal, radians. */
    private static Elevation(Velocity: Vec3): number { return Math.atan2(Velocity.Y, Math.hypot(Velocity.X, Velocity.Z)); }

    /** TUNED: the steepest a kicked arc may leave, radians (80 degrees): past it the ball is going straight up. */
    private static readonly SteepestKick = ToRadians(80);

    /** Launch turned By radians higher (lower for negative) about its own heading, its speed kept, within SteepestKick of level. */
    private static Raised(Launch: Vec3, By: number): Vec3 {
        const Flat = Math.hypot(Launch.X, Launch.Z);
        if (By === 0 || Flat < 1e-9) return Launch;
        const Angle = Clamp(Math.atan2(Launch.Y, Flat) + By, -ShotAssist.SteepestKick, ShotAssist.SteepestKick);
        const Speed = Launch.Length();
        return new Vec3(Launch.X / Flat, 0, Launch.Z / Flat).Scale(Speed * Math.cos(Angle)).PlusScaled(Vec3.Up, Speed * Math.sin(Angle));
    }

    /**
     * A swipe's spin, Revs rev/s, as the player gets it: in full up to SpinKnee, then each rev/s
     * past it at a 1/Hardening share at first, levelling off toward MaxSidespin (never reached).
     */
    static Harder(Revs: number): number {
        const Size = Math.abs(Revs);
        if (Size <= ShotAssist.SpinKnee) return Revs;
        const Room = ShotAssist.MaxSidespin - ShotAssist.SpinKnee;
        return Math.sign(Revs) * (ShotAssist.SpinKnee + Room * Math.tanh((Size - ShotAssist.SpinKnee) / (ShotAssist.Hardening * Room)));
    }

    /**
     * The mid-court arc from Contact: Solved (a launch landing on Target) if it clears the net by
     * NetMargin; otherwise the least higher rise that does, along the same heading, with the
     * forward speed that still lands it as far as Target.
     */
    private static Arc(At: Vec3, Solved: Vec3, Target: Vec3, Top: number, Side: number, Margin: number): Vec3 {
        const Heading = new Vec3(Solved.X, 0, Solved.Z).Normalized();
        const Reach = Target.Minus(At).Dot(Heading);
        if (ShotAssist.Clears(At, Solved, Top, Side, Margin)) return Solved;
        let Low = Solved.Y, High = Solved.Y + ShotAssist.MostRaise;
        for (let Halving = 0; Halving < ShotAssist.Halvings; Halving++) {
            const Middle = (Low + High) / 2;
            if (ShotAssist.Clears(At, ShotAssist.Launch(At, Heading, Middle, Reach, Top, Side), Top, Side, Margin)) High = Middle; else Low = Middle;
        }
        return ShotAssist.Launch(At, Heading, High, Reach, Top, Side);
    }

    /** The launch along Heading rising at Rise, m/s, whose forward speed carries it Reach along Heading before it comes down. */
    private static Launch(At: Vec3, Heading: Vec3, Rise: number, Reach: number, Top: number, Side: number): Vec3 {
        let Low = 0, High = ShotAssist.FastestAcross;
        for (let Halving = 0; Halving < ShotAssist.AcrossHalvings; Halving++) {
            const Middle = (Low + High) / 2;
            const Trial = Heading.Scale(Middle).PlusScaled(Vec3.Up, Rise);
            const Carried = LaunchSolver.Landing(new BallState(At, Trial, SpinVector.Of(Trial, Top, Side)), ShotAssist.TrialStep).Minus(At).Dot(Heading);
            if (Carried < Reach) Low = Middle; else High = Middle;
        }
        return Heading.Scale((Low + High) / 2).PlusScaled(Vec3.Up, Rise);
    }

    private static Clears(At: Vec3, Launch: Vec3, Top: number, Side: number, Margin: number): boolean {
        return ShotAssist.HeightAtNet(new BallState(At, Launch, SpinVector.Of(Launch, Top, Side))) >= NetSpec.Height + BallSpec.Radius + Margin;
    }

    /** How high the ball's centre is as it flies over the net's line, m; below the table if it never gets there. */
    private static HeightAtNet(Ball: BallState): number {
        for (let Flown = 0; Flown < 3.0; Flown += ShotAssist.TrialStep) {
            const Next = Flight.Step(Ball, ShotAssist.TrialStep);
            const From = Ball.Position.Z, To = Next.Position.Z;
            if (From > 0 && To <= 0)
                return Ball.Position.Y + (Next.Position.Y - Ball.Position.Y) * From / (From - To);
            if (Next.Position.Y < 0) return -1;
            Ball = Next;
        }
        return -1;
    }

    /**
     * The heading a stroke is aimed along, degrees right of straight: the way the racket travels
     * through the ball (SwipeHeading) plus KeyAim for each held A/D (KeyTilt, -1 to 1), held
     * within MostAim.
     */
    static AimOf(Moving: Vec3, KeyTilt: number): number {
        return Clamp(ShotAssist.SwipeHeading(Moving) + KeyTilt * ShotAssist.KeyAim, -ShotAssist.MostAim, ShotAssist.MostAim);
    }

    /**
     * The racket's horizontal travel as a heading, degrees right of straight, its forward part read
     * as at least LeastPush. A chop's pull back is its stroke as a push is a drive's, so its size
     * counts as the forward part: sliding across during a firm pull aims a chop no wider than the
     * same slide during a push as firm.
     */
    static SwipeHeading(Moving: Vec3): number {
        return ToDegrees(Math.atan2(Moving.X, Math.max(Math.abs(Moving.Z), ShotAssist.LeastPush)));
    }

    /**
     * The swing the contact is brushed by for spin: Swing's reading of the push along Way and the
     * lift, with the sideways motion across Way in full (Swing cuts it to a quarter so a chase
     * cannot throw the ball wide), scaled up SwipeSpin times to a real racket's. The shots pass the
     * way the face looks (FaceHeading) as Way: the swipe aims the ball, and its part across the
     * face is what spins it.
     */
    private static Brush(Moving: Vec3, Way: Vec3): Vec3 {
        const Across = Way.Cross(Vec3.Up).Normalized();
        const Sideways = Moving.Dot(Across);
        // A chop's cut (Swing.Cut, a pull back) is scaled up to a real racket's as the swipe is: a mouse pulls at 1 to 3 m/s, a chopping racket cuts at 10 and more.
        return Swing.Read(Moving, Way).PlusScaled(Across, Sideways * (ShotAssist.SwipeSpin * ShotAssist.Dwell * ShotAssist.Graze(Moving, Across) - Swing.SideShare))
                                       .PlusScaled(Vec3.Up, -Swing.Cut(Moving, Way) * (ShotAssist.SwipeSpin * ShotAssist.Dwell - 1));
    }

    /**
     * How much more a swipe spins the ball for crossing the face rather than pushing into it: 1 for a
     * swing straight through the face, rising to 1 + GrazeBoost for one that only brushes across it
     * (the sine of the swing's angle from the face's normal, on the table's plane). A thin contact
     * spends its grip on spin rather than on pace, as a brushed serve does.
     */
    private static Graze(Moving: Vec3, Across: Vec3): number {
        const Flat = Math.hypot(Moving.X, Moving.Z);
        return Flat < 1e-9 ? 1 : 1 + ShotAssist.GrazeBoost * Math.abs(Moving.Dot(Across)) / Flat;
    }

    /**
     * Incoming as though it arrived square to a face looking Aimed degrees: turned about the
     * vertical, its spin with it, so that it comes straight at the face. The face's angle across
     * the ball's line would brush it to sidespin of its own and curve a plain stroke off the line
     * the face looks along; the owner wants the curve to come from the swipe, so the spin is
     * worked out against a square ball. A ball falling straight down (a toss) is already square.
     */
    private static Square(Incoming: BallState, Aimed: number): BallState {
        const V = Incoming.Velocity;
        if (Math.hypot(V.X, V.Z) < 1e-9) return Incoming;
        return ShotAssist.Turned(Incoming, Aimed - ShotAssist.Heading(new Vec3(-V.X, 0, -V.Z)));
    }

    /**
     * The spin of a ball leaving along Heading with Top and Side rev/s (SpinVector.Of), plus the
     * Corkscrew share of Side about the line back along its flight, so it kicks on the bounce the
     * way it curves.
     */
    private static SpinOf(Heading: Vec3, Top: number, Side: number): Vec3 {
        const Back = new Vec3(-Heading.X, 0, -Heading.Z).Normalized();
        const Spin = SpinVector.Of(Heading, Top, Side);
        return Back.IsFinite() ? Spin.PlusScaled(Back, ShotAssist.Corkscrew * Side * 2 * Math.PI) : Spin;
    }

    /**
     * The way the racket's face looks across the table, degrees right of straight (the camera's
     * way, turned by the tilt keys); straight for a face turned flat up or down. The spin is worked
     * out in this frame: a swing along it brushes nothing across the face and the ball flies
     * straight; a swing across it brushes the ball to sidespin and it curves.
     */
    private static FaceHeading(Racket: RacketPose): number {
        const Across = new Vec3(Racket.Normal.X, 0, Racket.Normal.Z);
        return Across.Length() < 1e-6 || Across.Z >= 0 ? 0 : ShotAssist.Heading(Across);
    }

    /**
     * TUNED (the owner, December 2026: "too much power, lower it a bit, like in the middle"): the
     * push read as the power, m/s, halfway between the swing's whole speed along Way and its part
     * straight down the table. Read along Way alone, a diagonal swing hit harder than the same
     * swing straight on; the forward part alone undercounts a swing toward a corner.
     */
    private static PushAlong(Moving: Vec3, Way: Vec3): number {
        return Math.max(0, (Moving.Dot(Way) + Moving.Dot(ShotAssist.Ahead)) / 2);
    }

    /** The horizontal unit direction Degrees right of straight down the table toward the computer. */
    private static Along(Degrees: number): Vec3 {
        return new Vec3(Math.sin(ToRadians(Degrees)), 0, -Math.cos(ToRadians(Degrees)));
    }

    /** Degrees right of straight down the table toward the computer (-Z), of a horizontal direction. */
    static Heading(Direction: Vec3): number { return ToDegrees(Math.atan2(Direction.X, -Direction.Z)); }

    /** Ball turned about the vertical by Degrees to the right, its spin with it, so topspin stays topspin. */
    private static Turned(Ball: BallState, Degrees: number): BallState {
        const Cos = Math.cos(ToRadians(Degrees)), Sin = Math.sin(ToRadians(Degrees));
        return new BallState(Ball.Position, ShotAssist.TurnedVec(Ball.Velocity, Cos, Sin), ShotAssist.TurnedVec(Ball.Spin, Cos, Sin));
    }

    private static TurnedVec(V: Vec3, Cos: number, Sin: number): Vec3 {
        return new Vec3(V.X * Cos - V.Z * Sin, V.Y, V.X * Sin + V.Z * Cos);
    }

    /** 1 mid-blade, falling to 0 at the rim, with a clean core that shrinks as the ball arrives faster. */
    static ContactQuality(Incoming: BallState, At: Vec3, Racket: RacketPose): number {
        const Normal = Racket.Normal;
        const Offset = At.Minus(Racket.Centre);
        const OffCentre = Math.min(1, Offset.Minus(Normal.Scale(Offset.Dot(Normal))).Length() / RacketSpec.BladeRadius);
        const PaceFraction = Clamp((Incoming.Velocity.Length() - ShotAssist.QualityPaceFrom) / ShotAssist.QualityPaceSpan, 0, 1);
        const Core = Math.max(ShotAssist.QualityCoreMin, ShotAssist.QualityCore - ShotAssist.QualityPaceLoss * PaceFraction);
        const Rim = Core + ShotAssist.QualityFalloff;
        return Clamp((Rim - OffCentre) / (Rim - Core), 0, 1);
    }
}
