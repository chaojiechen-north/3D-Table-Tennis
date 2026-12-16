import { test } from "vitest";
import { BallState } from "../../src/engine/BallState";
import { Collisions } from "../../src/engine/Collisions";
import { Contact } from "../../src/engine/Contact";
import { Flight } from "../../src/engine/Flight";
import { LaunchSolver } from "../../src/engine/LaunchSolver";
import { NetSpec, RacketSpec, TableSpec } from "../../src/engine/Specs";
import { SpinVector } from "../../src/engine/SpinVector";
import { Surface } from "../../src/engine/Surface";
import { Vec3 } from "../../src/engine/math/Vec3";
import { CursorFollower } from "../../src/game/control/CursorFollower";
import { RacketPose } from "../../src/game/control/RacketPose";
import { Swing } from "../../src/game/control/Swing";
import { Feeder } from "../../src/game/Feeder";
import { FixedClock } from "../../src/game/FixedClock";
import { ShotAssist } from "../../src/game/ShotAssist";
import { Check } from "../Measure";

const Forward = new Vec3(0, 0, -1), Right = new Vec3(1, 0, 0);
const Signed = (V: number, D: number) => (V >= 0 ? "+" : "") + V.toFixed(D);

/** A drill's feed, flown until it has bounced on the player's side and come back to z = 1.0. */
function Met(Drill: number): BallState {
    const Feed = new Feeder();
    let Ball = Feed.Next();
    for (let Each = 1; Each <= Drill; Each++) Ball = Feed.Next();
    let Bounced = false;
    while (!(Bounced && Ball.Position.Z >= 1.0)) {
        const Next = Collisions.Resolve(Ball, Flight.Step(Ball, FixedClock.Step), FixedClock.Step, []);
        Ball = Next.Ball;
        Bounced ||= Next.Table && Ball.Position.Z > 0;
    }
    return Ball;
}

/**
 * Where Ball comes down at the table's height after a mid-blade hit by a racket pushed forward
 * at 2 m/s and sideways at Across, with A/D held at Tilt; the face turns with the keys as
 * CursorFollower turns it.
 */
function Landing(Ball: BallState, Tilt: number, Across: number): Vec3 {
    const Normal = Forward.PlusScaled(Right, Tilt * CursorFollower.FaceTilt).Normalized();
    const Moving = new Vec3(Across, 0, -2);
    const Racket = new RacketPose(Ball.Position.PlusScaled(Normal, -RacketSpec.BladeThickness), Normal, 0);
    const Struck = Contact.Bounce(Ball, Normal, Swing.Read(Moving, Normal), Surface.Racket);
    return LaunchSolver.Landing(new ShotAssist().Shoot(Ball, Struck, Racket, Moving, Tilt), FixedClock.Step);
}

/** Degrees a player opens the face to meet a backspin ball, as players are taught to (ShotAssist.Kick). */
const OpenToBackspin = 20;

/** The face a drill's ball is met with: square, or opened OpenToBackspin degrees if the drill is fed with backspin. */
function Faced(Drill: number): Vec3 {
    const Open = Feeder.Drills[Drill].TopRevs < 0 ? OpenToBackspin * Math.PI / 180 : 0;
    return new Vec3(0, Math.sin(Open), -Math.cos(Open));
}

/** Where Ball comes down after a mid-blade hit by a racket with Normal, pushed straight forward at Push, m/s. */
function Pushed(Ball: BallState, Push: number, Normal: Vec3 = Forward): Vec3 {
    const Moving = new Vec3(0, 0, -Push);
    const Racket = new RacketPose(Ball.Position.PlusScaled(Normal, -RacketSpec.BladeThickness), Normal, 0);
    const Shot = new ShotAssist().Shoot(Ball, Contact.Bounce(Ball, Normal, Swing.Read(Moving, Forward), Surface.Racket), Racket, Moving, 0);
    return LaunchSolver.Landing(Shot, FixedClock.Step);
}

/**
 * The owner's ask: the forward push is the power. For every drill, a harder push lands deeper
 * (1.5, 3 and 4.5 m/s in turn), an ordinary 3 m/s push lands on the computer's court, and the
 * racket's full 6 m/s carries past its end line (ITTF Law 2.7.1: out). The backspin drill is met
 * with the face opened, as players meet backspin (Faced).
 */
test("APushIsThePowerAndTooMuchGoesLong", () => {
    let Measured = "";
    let AllRight = true;
    for (let Drill = 0; Drill < Feeder.Drills.length; Drill++) {
        const Ball = Met(Drill);
        const Face = Faced(Drill);
        const Soft = Pushed(Ball, 1.5, Face).Z, Ordinary = Pushed(Ball, 3, Face).Z, Firm = Pushed(Ball, 4.5, Face).Z, Full = Pushed(Ball, 6, Face).Z;
        AllRight &&= Soft > Ordinary && Ordinary > Firm && Ordinary < 0 && Ordinary > -TableSpec.HalfLength && Full < -TableSpec.HalfLength;
        Measured += `${Feeder.Drills[Drill].Name}: lands at z ${Signed(Soft, 2)}, ${Signed(Ordinary, 2)}, ${Signed(Firm, 2)}, ${Signed(Full, 2)}; `;
    }
    Check(AllRight, Measured);
});

/**
 * The ball as it leaves a hit by a racket with Normal, moving at Moving, with A/D held at Tilt,
 * met OffCentre metres across the blade from its middle; and the aim it was given.
 */
function Struck(Ball: BallState, Normal: Vec3, Moving: Vec3, Tilt = 0, OffCentre = 0): { Shot: BallState; Aimed: number } {
    const Across = Normal.Cross(Vec3.Up).Normalized();
    const Racket = new RacketPose(Ball.Position.PlusScaled(Normal, -RacketSpec.BladeThickness).PlusScaled(Across, OffCentre), Normal, 0);
    const Shots = new ShotAssist();
    const Shot = Shots.Shoot(Ball, Contact.Bounce(Ball, Normal, Swing.Read(Moving, Forward), Surface.Racket), Racket, Moving, Tilt);
    return { Shot, Aimed: Shots.Last()!.AimedDegrees };
}

/**
 * The owner's ask (December 2026): swiping spins the ball as a real stroke would, and the curve can
 * be seen. For every drill, met square and pushed at 2 m/s, a sideways swipe of 2 and then 4 m/s
 * puts more and more sidespin on it: the 2 m/s swipe 30 rev/s or more, about the 40 to 50 rev/s
 * world-class serves average (Yoshida et al., 2009 World Championships), and the 4 m/s swipe at
 * least twice what the raw contact gives. The ball leaves along the line it was aimed along,
 * within a degree, and then curves off it the way the Magnus force (w x v) pushes a ball with
 * that sidespin, by 15 cm or more at the 4 m/s swipe.
 */
test("ASwipeSpinsTheBallAndItsCurveShows", () => {
    let Measured = "";
    let AllRight = true;
    for (let Drill = 0; Drill < Feeder.Drills.length; Drill++) {
        const Ball = Met(Drill);
        const Spin = [0, 0, 0];
        let Raw = 0, WorstLeave = 0, Curve = 0, CurveWay = true;
        for (let Each = 0; Each < 3; Each++) {
            const Moving = new Vec3(2.0 * Each, 0, -2);
            const { Shot, Aimed } = Struck(Ball, Forward, Moving);
            Spin[Each] = Math.abs(SpinVector.SideRevs(Shot.Spin));
            WorstLeave = Math.max(WorstLeave, Math.abs(ShotAssist.Heading(Shot.Velocity) - Aimed));
            if (Each < 2) continue;
            Raw = Math.abs(SpinVector.SideRevs(Contact.Bounce(Ball, Forward, Swing.Read(Moving, Forward), Surface.Racket).Spin));
            // Across the line of flight, how far the landing is from where the launch line would have put it.
            const Down = LaunchSolver.Landing(Shot, FixedClock.Step);
            const Line = new Vec3(Shot.Velocity.X, 0, Shot.Velocity.Z).Normalized();
            const Off = Down.Minus(Shot.Position);
            const Across = Line.Cross(Vec3.Up).Dot(new Vec3(Off.X, 0, Off.Z));   // + is to the line's right
            const Magnus = Shot.Spin.Cross(Shot.Velocity).Dot(Line.Cross(Vec3.Up));
            Curve = Math.abs(Across);
            CurveWay = Math.sign(Across) === Math.sign(Magnus);
        }
        AllRight &&= Spin[0] < Spin[1] && Spin[1] < Spin[2] && Spin[1] >= 30 && Spin[2] >= 2 * Raw
                  && WorstLeave < 1 && Curve >= 0.15 && CurveWay;
        Measured += `${Feeder.Drills[Drill].Name}: sidespin ${Spin[0].toFixed(1)}, ${Spin[1].toFixed(1)}, ${Spin[2].toFixed(1)} rev/s `
                  + `(raw contact ${Raw.toFixed(1)}), leaves ${WorstLeave.toFixed(2)} deg off the aim, curves ${(Curve * 100).toFixed(0)} cm `
                  + `${CurveWay ? "the Magnus way" : "AGAINST Magnus"}; `;
    }
    Check(AllRight, Measured);
});

/** A face looking Degrees right of straight down the table (the camera's way), level. */
const Looking = (Degrees: number) => new Vec3(Math.sin(Degrees * Math.PI / 180), 0, -Math.cos(Degrees * Math.PI / 180));

/**
 * The owner's ask (December 2026, after a serve swung to the left flew right): the ball goes the
 * way the racket swings, whichever way the face looks and however near the rim it is met. For
 * every drill, a face looking 0 or 30 degrees either way (the camera's way), a swing to the left,
 * straight on or to the right (3 m/s forward, 0 or 2 m/s across), met mid-blade or 6.5 cm off
 * the middle, leaves within a degree of the swing's own heading, on the swing's side of straight.
 * A held A or D adds KeyAim to it, within a degree.
 */
test("TheBallGoesTheWayTheRacketSwings", () => {
    let Measured = "";
    let AllRight = true;
    for (let Drill = 0; Drill < Feeder.Drills.length; Drill++) {
        const Ball = Met(Drill);
        let Worst = 0, WrongSide = 0;
        for (const Degrees of [-30, 0, 30]) for (const Side of [-2, 0, 2]) for (const OffCentre of [0, 0.065]) {
            const Moving = new Vec3(Side, 0, -3);
            const Leaves = ShotAssist.Heading(Struck(Ball, Looking(Degrees), Moving, 0, OffCentre).Shot.Velocity);
            Worst = Math.max(Worst, Math.abs(Leaves - ShotAssist.SwipeHeading(Moving)));
            if (Side !== 0 && Math.sign(Leaves) !== Math.sign(Side)) WrongSide++;
        }
        const Keyed = (Tilt: number) => ShotAssist.Heading(Struck(Ball, Forward, new Vec3(0, 0, -2), Tilt).Shot.Velocity);
        const Left = Keyed(-1), RightKey = Keyed(1);
        AllRight &&= Worst < 1 && WrongSide === 0 && Math.abs(Left + ShotAssist.KeyAim) < 1 && Math.abs(RightKey - ShotAssist.KeyAim) < 1;
        Measured += `${Feeder.Drills[Drill].Name}: worst ${Worst.toFixed(2)} deg off the swing over 18 faces, swings and contacts, ${WrongSide} on the wrong side; `
                  + `A ${Signed(Left, 1)}, D ${Signed(RightKey, 1)} deg; `;
    }
    Check(AllRight, Measured);
});

/**
 * The owner's recording (2026-12-02 21:57): a serve from the near-right corner, the camera (and
 * so the face) turned a little to the right, swung up and to the left toward the far-left corner,
 * flew right. A toss falls straight down, so nothing but the swing can send it sideways. Struck
 * by that swing (1.5 m/s to the left, 2.5 m/s forward) mid-blade and 6 cm off the middle, the
 * served ball leaves to the left, within a degree of the swing's heading.
 */
test("AServeSwungLeftGoesLeftWhicheverWayTheCameraLooks", () => {
    let Measured = "";
    let AllRight = true;
    const Toss = new BallState(new Vec3(0.5, 0.3, 1.5), new Vec3(0, -2.5, 0), Vec3.Zero);
    const Moving = new Vec3(-1.5, 0, -2.5);
    for (const Camera of [0, 15, 30]) for (const OffCentre of [0, 0.06]) {
        const Face = Looking(Camera), Across = Face.Cross(Vec3.Up).Normalized();
        const Racket = new RacketPose(Toss.Position.PlusScaled(Face, -RacketSpec.BladeThickness).PlusScaled(Across, OffCentre), Face, 0);
        const Served = new ShotAssist().Serve(Toss, Contact.Bounce(Toss, Face, Swing.Read(Moving, Forward), Surface.Racket), Racket, Moving, 0);
        const Leaves = ShotAssist.Heading(Served.Velocity);
        AllRight &&= Leaves < 0 && Math.abs(Leaves - ShotAssist.SwipeHeading(Moving)) < 1;
        Measured += `camera ${Camera} deg, ${(OffCentre * 100).toFixed(0)} cm off the middle: leaves ${Signed(Leaves, 1)} deg (swing ${Signed(ShotAssist.SwipeHeading(Moving), 1)}); `;
    }
    Check(AllRight, Measured);
});

/**
 * The owner's test (December 2026): from a corner view, no tilt keys, only the camera and the
 * swipe, a plain stroke goes corner to corner. A ball met near the player's near-left corner by a
 * face looking toward the computer's far-right corner (as a camera there looks), and pushed along
 * that way at an ordinary 3 m/s, lands on the computer's court ([ITTF] 2.7.1), on its right half,
 * within 20 cm of the line from where it was struck toward that corner. Mirrored, likewise.
 */
test("APlainStrokeFromACornerViewGoesCornerToCorner", () => {
    let Measured = "";
    let AllRight = true;
    for (const Side of [-1, 1]) {
        const From = new Vec3(0.65 * Side, 0.25, 1.6);
        const Ball = new BallState(From, new Vec3(0, 1.2, 5.5), Vec3.Zero);
        const Corner = new Vec3(-TableSpec.HalfWidth * Side, 0, -TableSpec.HalfLength);
        const Way = new Vec3(Corner.X - From.X, 0, Corner.Z - From.Z).Normalized();
        const { Shot } = Struck(Ball, Way, Way.Scale(3));
        const Down = LaunchSolver.Landing(Shot, FixedClock.Step);
        const Off = Math.abs(Way.Cross(Vec3.Up).Dot(new Vec3(Down.X - From.X, 0, Down.Z - From.Z)));
        const OnTheirHalf = Down.Z < 0 && Down.Z >= -TableSpec.HalfLength && Math.abs(Down.X) <= TableSpec.HalfWidth && Down.X * -Side > 0;
        AllRight &&= OnTheirHalf && Off < 0.2;
        Measured += `struck at x ${Signed(From.X, 2)} toward the corner at x ${Signed(Corner.X, 2)} (${Signed(ShotAssist.Heading(Way), 1)} deg): `
                  + `leaves ${Signed(ShotAssist.Heading(Shot.Velocity), 1)} deg, lands at x ${Signed(Down.X, 2)} z ${Signed(Down.Z, 2)}, ${(Off * 100).toFixed(0)} cm off the line; `;
    }
    Check(AllRight, Measured);
});

/**
 * And a shot can miss: aimed hard toward the side the ball is on, with the key held and the
 * racket swept that way at 4 m/s, no drill's return comes down on the computer's court (ITTF
 * Law 2.7.1): it lands past the sideline, or short of the net if the contact sent it there.
 */
test("AWideAimMisses", () => {
    let Measured = "";
    let AllOut = true;
    for (let Drill = 0; Drill < Feeder.Drills.length; Drill++) {
        const Ball = Met(Drill);
        const Side = Ball.Position.X >= 0 ? 1 : -1;
        const Down = Landing(Ball, Side, 4 * Side);
        AllOut &&= Math.abs(Down.X) > TableSpec.HalfWidth || Down.Z > 0 || Down.Z < -TableSpec.HalfLength;
        Measured += `${Feeder.Drills[Drill].Name}: lands at x ${Signed(Down.X, 2)} z ${Signed(Down.Z, 2)}; `;
    }
    Check(AllOut, Measured);
});

/**
 * The owner's ask (December 2026): "the more perpendicular the racket is to the ball ... the more
 * spin". For every drill, met square, a 3 m/s swing turned further across the face (0, 20, 40
 * degrees) spins the ball more each time; and a thin contact spins more than a thick one with the
 * same sideways speed: a 1.5 m/s swipe across with no push beats the same 1.5 m/s swipe under a
 * 3 m/s push, as a brushed stroke spends its grip on spin rather than pace.
 */
test("AThinnerBrushSpinsTheBallMore", () => {
    let Measured = "";
    let AllRight = true;
    const Side = (Ball: BallState, Moving: Vec3) => Math.abs(SpinVector.SideRevs(Struck(Ball, Forward, Moving).Shot.Spin));
    for (let Drill = 0; Drill < Feeder.Drills.length; Drill++) {
        const Ball = Met(Drill);
        const Turned = [0, 20, 40].map(Deg => Side(Ball, new Vec3(Math.sin(Deg * Math.PI / 180) * 3, 0, -Math.cos(Deg * Math.PI / 180) * 3)));
        const Thin = Side(Ball, new Vec3(1.5, 0, -0.01)), Thick = Side(Ball, new Vec3(1.5, 0, -3));
        AllRight &&= Turned[0] < Turned[1] && Turned[1] < Turned[2] && Thin > Thick;
        Measured += `${Feeder.Drills[Drill].Name}: sidespin at 0/20/40 deg ${Turned.map(Each => Each.toFixed(0)).join("/")} rev/s; thin ${Thin.toFixed(0)} vs thick ${Thick.toFixed(0)}; `;
    }
    Check(AllRight, Measured);
});

/**
 * The owner's ask (December 2026): "the sudden snap of the ball when it hits the table". For every
 * drill, a ball swiped sideways at 0.6 m/s (each way) under a 2 m/s push curves in the air and, when
 * it bounces on the computer's court, snaps further the same way: the bounce adds at least
 * 0.2 m/s of sideways speed in the direction the Magnus force (w x v) was already bending it.
 * A plain push gets no snap (under 0.05 m/s). The backspin drill is met with the face opened (Faced).
 */
test("ASidespunBallSnapsTheWayItCurvesOffTheTable", () => {
    let Measured = "";
    let AllRight = true;
    const Snap = (Ball: BallState, Across: number, Face: Vec3) => {
        let Flying = Struck(Ball, Face, new Vec3(Across, 0, -2)).Shot;
        const Curve = Flying.Spin.Cross(Flying.Velocity).X;
        for (let Steps = 0; Steps < 2 / FixedClock.Step; Steps++) {
            const Next = Collisions.Resolve(Flying, Flight.Step(Flying, FixedClock.Step), FixedClock.Step, []);
            if (Next.Table) return { Kick: Next.Ball.Velocity.X - Flying.Velocity.X, Curve, Landed: Flying.Position.Z < 0 };
            Flying = Next.Ball;
        }
        return { Kick: NaN, Curve, Landed: false };
    };
    for (let Drill = 0; Drill < Feeder.Drills.length; Drill++) {
        const Ball = Met(Drill);
        const Left = Snap(Ball, -0.6, Faced(Drill)), Right = Snap(Ball, 0.6, Faced(Drill)), Plain = Snap(Ball, 0, Faced(Drill));
        AllRight &&= [Left, Right].every(Each => Each.Landed && Math.sign(Each.Kick) === Math.sign(Each.Curve) && Math.abs(Each.Kick) >= 0.2)
                  && Plain.Landed && Math.abs(Plain.Kick) < 0.05;
        Measured += `${Feeder.Drills[Drill].Name}: swiped left kicks ${Signed(Left.Kick, 2)} m/s (curving ${Left.Curve < 0 ? "-x" : "+x"}), right ${Signed(Right.Kick, 2)} (curving ${Right.Curve < 0 ? "-x" : "+x"}), plain ${Signed(Plain.Kick, 2)}; `;
    }
    Check(AllRight, Measured);
});

/**
 * The owner's ask (December 2026): pulling the racket back as it meets the ball chops it. A real
 * chop cuts down under the ball with an open face and sends it back slow and heavy with backspin,
 * the more the faster the cut; the mouse moves the racket only across the table, so the pull back
 * toward the player stands for that cut. For every drill, met square mid-blade, a pull of 1, 2 and
 * 3 m/s leaves backspin (the ball's front turning up, SpinVector.TopRevs < 0), more for each
 * harder pull, and the 2 m/s pull 30 rev/s or more, as the firm swipe's sidespin is held to above
 * (about the 40 to 50 rev/s world-class serves average, Yoshida et al., 2009 World Championships).
 * The raw contact alone (?assist=off) cuts it to backspin too. The 2 m/s chop comes down on the
 * computer's court ([ITTF] 2.7.1), past the first quarter of it as a real chop carries deep rather
 * than dropping over the net, and even the racket's full 6 m/s pull does not carry past the end line.
 */
test("APullBackChopsTheBall", () => {
    let Measured = "";
    let AllRight = true;
    for (let Drill = 0; Drill < Feeder.Drills.length; Drill++) {
        const Ball = Met(Drill);
        const Back = [1, 2, 3].map(Pull => -SpinVector.TopRevs(Struck(Ball, Forward, new Vec3(0, 0, Pull)).Shot.Velocity, Struck(Ball, Forward, new Vec3(0, 0, Pull)).Shot.Spin));
        const RawStruck = Contact.Bounce(Ball, Forward, Swing.Read(new Vec3(0, 0, 2), Forward), Surface.Racket);
        const Raw = -SpinVector.TopRevs(RawStruck.Velocity, RawStruck.Spin);
        const Down = LaunchSolver.Landing(Struck(Ball, Forward, new Vec3(0, 0, 2)).Shot, FixedClock.Step);
        const Full = LaunchSolver.Landing(Struck(Ball, Forward, new Vec3(0, 0, 6)).Shot, FixedClock.Step);
        const OnTheirCourt = Down.Z < -TableSpec.HalfLength / 4 && Down.Z >= -TableSpec.HalfLength && Math.abs(Down.X) <= TableSpec.HalfWidth;
        AllRight &&= Back[0] > 0 && Back[0] < Back[1] && Back[1] < Back[2] && Back[1] >= 30 && Raw > 0 && OnTheirCourt && Full.Z >= -TableSpec.HalfLength;
        Measured += `${Feeder.Drills[Drill].Name}: backspin ${Back.map(Each => Each.toFixed(0)).join("/")} rev/s at 1/2/3 m/s pulls (raw contact ${Raw.toFixed(0)}), `
                  + `the 2 m/s chop lands at x ${Signed(Down.X, 2)} z ${Signed(Down.Z, 2)}, the 6 m/s one at z ${Signed(Full.Z, 2)}; `;
    }
    Check(AllRight, Measured);
});

/** How high the ball's centre is above the net's tape as it flies over the net's line, m; NaN if it never gets there. */
function OverTheNet(Shot: BallState): number {
    let Ball = Shot;
    for (let Steps = 0; Steps < 3 / FixedClock.Step; Steps++) {
        const Next = Flight.Step(Ball, FixedClock.Step);
        if (Ball.Position.Z > 0 && Next.Position.Z <= 0) return Ball.Position.Y - NetSpec.Height;
        if (Next.Position.Y < 0) return NaN;
        Ball = Next;
    }
    return NaN;
}

/**
 * The owner (December 2026: "I expected it to go high but it's not", after a coach's chop video):
 * a chop floats. A chop is struck down under a falling ball with an open face and sails back high
 * and slow, carried by its backspin, as coaches teach it; a push drives through on a lower line.
 * For every drill, met behind the end line, a 2 m/s pull's chop crosses the net higher than a
 * 3 m/s push's drive, at least 20 cm above the tape, and still comes down on the computer's court
 * ([ITTF] 2.7.1).
 */
test("AChopFloatsHighOverTheNet", () => {
    let Measured = "";
    let AllRight = true;
    for (let Drill = 0; Drill < Feeder.Drills.length; Drill++) {
        let Ball = Met(Drill);
        Ball = new BallState(new Vec3(Ball.Position.X, Ball.Position.Y, TableSpec.HalfLength + 0.2), Ball.Velocity, Ball.Spin);
        const Chop = Struck(Ball, Forward, new Vec3(0, 0, 2)).Shot, Push = Struck(Ball, Forward, new Vec3(0, 0, -3)).Shot;
        const ChopOver = OverTheNet(Chop), PushOver = OverTheNet(Push);
        const Down = LaunchSolver.Landing(Chop, FixedClock.Step);
        const Lands = Down.Z < 0 && Down.Z >= -TableSpec.HalfLength && Math.abs(Down.X) <= TableSpec.HalfWidth;
        AllRight &&= ChopOver > PushOver && ChopOver >= 0.2 && Lands;
        Measured += `${Feeder.Drills[Drill].Name}: the chop crosses ${(ChopOver * 100).toFixed(0)} cm over the tape, the push ${(PushOver * 100).toFixed(0)} cm; `
                  + `the chop lands at z ${Signed(Down.Z, 2)}; `;
    }
    Check(AllRight, Measured);
});

/**
 * The owner (December 2026): "if the opponent applies backspin, I need to hit the ball considering
 * that it's backspin". Players are taught to open the face against backspin and close it against
 * topspin, because off a level face backspin throws the ball down and topspin throws it up. The
 * warm-up's ball, met with 30 rev/s more backspin, its plain roll, or 30 rev/s more topspin, all
 * pushed at 3 m/s off a level face: the backspin crosses lowest and nets, the topspin highest and
 * deepest. Opening the face 20 degrees lands the backspin; closing it 10 degrees brings the topspin
 * shorter. A 1 m/s pull's chop answers the backspin off the level face, as a push answers a push.
 * The plain ball's kick is under half a degree, so ordinary returns fly as before.
 */
test("IncomingSpinKicksTheReturnAndTheFaceAnswersIt", () => {
    const Met0 = Met(0);
    const With = (Top: number) => new BallState(Met0.Position, Met0.Velocity, SpinVector.Of(Met0.Velocity, ShotAssist.PlainTopRevs + Top, 0));
    const Back = With(-30), Plain = With(0), Over = With(30);
    const Pitched = (Degrees: number) => new Vec3(0, Math.sin(Degrees * Math.PI / 180), -Math.cos(Degrees * Math.PI / 180));
    const Shot = (Ball: BallState, Face: Vec3, Moving = new Vec3(0, 0, -3)) => Struck(Ball, Face, Moving).Shot;
    const Lands = (Shot: BallState) => {
        const Down = LaunchSolver.Landing(Shot, FixedClock.Step);
        return OverTheNet(Shot) > 0 && Down.Z < 0 && Down.Z >= -TableSpec.HalfLength;
    };
    const BackLevel = Shot(Back, Forward), PlainLevel = Shot(Plain, Forward), OverLevel = Shot(Over, Forward);
    const BackOpen = Shot(Back, Pitched(20)), OverClosed = Shot(Over, Pitched(-10)), BackChop = Shot(Back, Forward, new Vec3(0, 0, 1));
    const Depth = (Shot: BallState) => LaunchSolver.Landing(Shot, FixedClock.Step).Z;
    const Cm = (Shot: BallState) => (OverTheNet(Shot) * 100).toFixed(0);
    const PlainKick = Math.abs(ShotAssist.Kick(Plain, new RacketPose(Plain.Position, Forward, 0), new Vec3(0, 0, -3))) * 180 / Math.PI;
    Check(OverTheNet(BackLevel) < OverTheNet(PlainLevel) && OverTheNet(PlainLevel) < OverTheNet(OverLevel) && !Lands(BackLevel)
          && Depth(OverLevel) < Depth(PlainLevel) && Lands(BackOpen) && Depth(OverClosed) > Depth(OverLevel) && Lands(BackChop) && PlainKick < 0.5,
          `level face crosses the tape by ${Cm(BackLevel)} / ${Cm(PlainLevel)} / ${Cm(OverLevel)} cm (backspin / plain / topspin), `
          + `landing z ${Signed(Depth(BackLevel), 2)} / ${Signed(Depth(PlainLevel), 2)} / ${Signed(Depth(OverLevel), 2)}; `
          + `backspin off a face opened 20 deg crosses ${Cm(BackOpen)} cm, lands z ${Signed(Depth(BackOpen), 2)}; `
          + `topspin off a face closed 10 deg lands z ${Signed(Depth(OverClosed), 2)}; `
          + `backspin chopped at 1 m/s crosses ${Cm(BackChop)} cm, lands z ${Signed(Depth(BackChop), 2)}; plain ball's kick ${PlainKick.toFixed(2)} deg`);
});

/**
 * The owner (December 2026): "keep the realistic part of the amount of spins". No swing the mouse
 * can make, up to the racket's full TrackSpeed (6 m/s) forward, back and across, met mid-blade or
 * 7 cm off the middle, on every drill or on a toss falling to be served, spins the ball beyond what
 * players are measured to reach: elite topspin forehands spin 117 +/- 29 rev/s (Kidokoro et al.,
 * 2022, three high-speed cameras), so none past 146 rev/s, a standard deviation above their mean.
 */
test("NoSwingSpinsTheBallBeyondWhatPlayersReach", () => {
    const Most = 117 + 29;
    let Worst = 0, Where = "";
    const Toss = new BallState(new Vec3(0.2, 0.3, 1.5), new Vec3(0, -2.5, 0), Vec3.Zero);
    const Balls: [string, BallState, boolean][] = Feeder.Drills.map((Each, Drill) => [Each.Name, Met(Drill), false] as [string, BallState, boolean]);
    Balls.push(["a toss", Toss, true]);
    for (const [Name, Ball, Serve] of Balls)
        for (let X = -6; X <= 6; X += 2) for (let Z = -6; Z <= 6; Z += 2) for (const OffCentre of [0, 0.07]) {
            const Moving = new Vec3(X, 0, Z);
            const Across = Forward.Cross(Vec3.Up).Normalized();
            const Racket = new RacketPose(Ball.Position.PlusScaled(Forward, -RacketSpec.BladeThickness).PlusScaled(Across, OffCentre), Forward, 0);
            const Contacted = Contact.Bounce(Ball, Forward, Swing.Read(Moving, Forward), Surface.Racket);
            const Shots = new ShotAssist();
            const Out = Serve ? Shots.Serve(Ball, Contacted, Racket, Moving, 0) : Shots.Shoot(Ball, Contacted, Racket, Moving, 0);
            const Revs = Out.Spin.Length() / (2 * Math.PI);
            if (Revs > Worst) { Worst = Revs; Where = `${Name}, swung at ${Moving}, ${(OffCentre * 100).toFixed(0)} cm off the middle`; }
        }
    Check(Worst <= Most, `the most spin any swing gives is ${Worst.toFixed(0)} rev/s (${Where}), against ${Most} measured`);
});

/**
 * The owner (December 2026): "too easy to spin ... make it harder to make it max spins". Up to
 * SpinKnee (about the 40 to 50 rev/s world-class serves average, Yoshida et al.) a swipe's spin is
 * its own; past it each rev/s takes more swing, and MaxSidespin is never quite reached. For every
 * drill, met square under a 2 m/s push, sidespin never falls as the swipe gets faster (0.5 to 6 m/s;
 * at the top the rubber's grip, not the swipe, limits it), a 1 m/s swipe keeps its spin in full, a
 * firm 2 or 3 m/s swipe (which reached 76 and the old 80 cap before) stays under 0.85 of
 * MaxSidespin, and only a fast one, 4 m/s or more (two-thirds of TrackSpeed), comes within a tenth of it.
 */
test("TheMostSpinTakesANearFullSwing", () => {
    let Measured = "";
    let AllRight = [0, 20, ShotAssist.SpinKnee].every(Revs => ShotAssist.Harder(Revs) === Revs && ShotAssist.Harder(-Revs) === -Revs)
                && ShotAssist.Harder(1000) < ShotAssist.MaxSidespin;
    const Swipes = [0.5, 1, 2, 3, 4, 5, 6];
    for (let Drill = 0; Drill < Feeder.Drills.length; Drill++) {
        const Ball = Met(Drill);
        const Side = Swipes.map(Across => Math.abs(SpinVector.SideRevs(Struck(Ball, Forward, new Vec3(Across, 0, -2)).Shot.Spin)));
        const Rising = Side.every((Each, At) => At === 0 || Each >= Side[At - 1] - 0.5);
        const NearMost = Swipes.filter((_, At) => Side[At] >= 0.9 * ShotAssist.MaxSidespin);
        AllRight &&= Rising && Side[1] <= ShotAssist.SpinKnee && Side[2] < 0.85 * ShotAssist.MaxSidespin && Side[3] < 0.85 * ShotAssist.MaxSidespin
                  && NearMost.every(Swipe => Swipe >= 4);
        Measured += `${Feeder.Drills[Drill].Name}: ${Side.map(Each => Each.toFixed(0)).join("/")} rev/s at ${Swipes.join("/")} m/s; `;
    }
    Check(AllRight, Measured);
});
