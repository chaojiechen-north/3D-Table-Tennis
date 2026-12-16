import * as THREE from "three";
import { Air } from "../../engine/Air";
import { BallSpec, TableSpec } from "../../engine/Specs";
import { Vec3 } from "../../engine/math/Vec3";
import { ReachEnvelope } from "../../game/control/ReachEnvelope";
import { RacketView } from "./RacketView";

/** What the ghost acts out: one lesson of the tutorial's. */
export type DemoKind = "Moving" | "Serving" | "Returns" | "Aiming" | "Chopping";

/** A target area on the far court, in table metres: X from X0 to X1, Z from Z0 to Z1 (all negative Z). */
export interface Zone { readonly X0: number; readonly X1: number; readonly Z0: number; readonly Z1: number }

/** One stretch of the ball's path: from A to B over Seconds, rising Arc metres above the straight line at its middle. */
interface Leg { readonly A: Vec3; readonly B: Vec3; readonly Seconds: number; readonly Arc: number }

/**
 * The tutorial's demonstration (owner, Dec 2026: "show a correct way on how to do it"): a
 * see-through paddle and ball acting out the lesson's stroke the right way, over and over, and the
 * aiming lesson's target zone glowing on the far court. A drawing only, on its own clock (game
 * seconds, so it moves at the game's pace even while the rally is held): it is never the game's
 * ball and nothing can hit it. The paths are drawn to read clearly, not flown.
 */
export class GhostDemo {
    readonly Root = new THREE.Group();

    private readonly Racket = new RacketView();
    private readonly Ball: THREE.Mesh;
    private readonly Target: THREE.Mesh;
    private Kind: DemoKind | null = null;
    private Aim: Zone | null = null;
    private Clock = 0;

    /** Where the demo's mouse points, on the hitting plane; null when no demo is showing. */
    private Pointing: Vec3 | null = null;

    /** Seconds since each of the demo's clicks in this loop, for the ones still showing; empty for none. */
    private ClickAges: number[] = [];

    /** TUNED: how long a click's ring shows, s of game time. */
    private static readonly ClickShows = 0.55;

    /** The serve demo's loop, s of game time. */
    private static readonly ServePeriod = 3.4;

    /** The serve's double-click, s into its loop: two clicks, just before the toss leaves the hand. */
    private static readonly ServeClicks = [0.38, 0.52];

    /**
     * The paddle's red face, as the demo holds it: a little up toward the player (so the hitting
     * face looks a little down the table) for every stroke but the chop, whose hitting face is open,
     * looking up toward the far end, as a chop meets the ball.
     */
    private static readonly Held = new Vec3(0, 0.15, 1).Normalized();
    private static readonly Open = new Vec3(0, -0.7, 1).Normalized();

    /** TUNED: a paddle's rest for the demo, a little behind the end line, as the player stands. */
    private static readonly Rest = new Vec3(0.2, 0.2, TableSpec.HalfLength + 0.5);

    constructor() {
        const Glass = new THREE.MeshBasicMaterial({ color: "#6fe0ff", transparent: true, opacity: 0.6, depthWrite: false });
        this.Racket.Root.traverse(Part => { if (Part instanceof THREE.Mesh) { Part.material = Glass; Part.castShadow = false; Part.receiveShadow = false; } });
        // A little larger than the real ball, so it can be followed against the table.
        this.Ball = new THREE.Mesh(new THREE.SphereGeometry(BallSpec.Radius * 1.3, 20, 14),
                                   new THREE.MeshBasicMaterial({ color: "#c8f4ff", transparent: true, opacity: 0.85, depthWrite: false }));
        this.Target = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
                                     new THREE.MeshBasicMaterial({ color: "#f0c65a", transparent: true, opacity: 0.35, depthWrite: false }));
        this.Target.rotation.x = -Math.PI / 2;
        this.Root.add(this.Racket.Root, this.Ball, this.Target);
        this.Show(null);
        this.ShowZone(null);
    }

    /** Where the demo's mouse cursor points, on the hitting plane; null when no demo is showing. */
    CursorAt(): Vec3 | null { return this.Kind === null ? null : this.Pointing; }

    /** Seconds since each of the demo's recent clicks (a double-click shows two), for their rings. */
    RecentClicks(): readonly number[] { return this.Kind === null ? [] : this.ClickAges; }

    /** How long a click's ring shows, s of game time. */
    static ClickLasts(): number { return GhostDemo.ClickShows; }

    /** Starts acting out Kind from its beginning, or stops (null). */
    Show(Kind: DemoKind | null): void {
        this.Kind = Kind;
        this.Clock = 0;
        this.Racket.Root.visible = this.Ball.visible = Kind !== null;
        this.Advance(0);
    }

    /** The target zone glowing on the far court (the aiming demo swipes toward it), or none. */
    ShowZone(Aim: Zone | null): void {
        this.Aim = Aim;
        this.Target.visible = Aim !== null;
        if (Aim === null) return;
        this.Target.scale.set(Aim.X1 - Aim.X0, Aim.Z1 - Aim.Z0, 1);
        this.Target.position.set((Aim.X0 + Aim.X1) / 2, 0.003, (Aim.Z0 + Aim.Z1) / 2);
    }

    /** Seconds of game time on: the demo moves on and loops, and the zone pulses. */
    Advance(Seconds: number): void {
        this.Clock += Seconds;
        if (this.Target.visible) (this.Target.material as THREE.MeshBasicMaterial).opacity = 0.28 + 0.14 * Math.sin(this.Clock * 5);
        if (this.Kind === null) return;
        const Frame: { Racket: Vec3; Ball: Vec3 | null; Pointer?: Vec3 } = this.Kind === "Moving" ? GhostDemo.Moving(this.Clock)
            : this.Kind === "Serving" ? GhostDemo.Serving(this.Clock)
            : this.Kind === "Chopping" ? GhostDemo.Chop(this.Clock)
            : GhostDemo.Return(this.Clock, this.Kind === "Aiming" ? this.Aim : null);
        this.Racket.Pose(Frame.Racket, this.Kind === "Chopping" ? GhostDemo.Open : GhostDemo.Held, 0.6);
        // The mouse that would move the paddle so: the game carries the racket to the cursor's point
        // on the hitting plane (CursorRay), so the demo's cursor points there, whatever the lift does;
        // a chop's cursor pulls back while the paddle holds and then cuts down (Frame.Pointer).
        const Mouse = Frame.Pointer ?? Frame.Racket;
        this.Pointing = new Vec3(Mouse.X, ReachEnvelope.HitY, Mouse.Z);
        const Into = this.Clock % GhostDemo.ServePeriod;
        this.ClickAges = this.Kind !== "Serving" ? [] : GhostDemo.ServeClicks.map(At => Into - At).filter(Age => Age >= 0 && Age < GhostDemo.ClickShows);
        this.Ball.visible = Frame.Ball !== null;
        if (Frame.Ball !== null) this.Ball.position.set(Frame.Ball.X, Frame.Ball.Y, Frame.Ball.Z);
    }

    /** The paddle sweeping across its end, left and right, with no ball. */
    private static Moving(T: number): { Racket: Vec3; Ball: Vec3 | null } {
        return { Racket: new Vec3(0.55 * Math.sin(T * 2.2), 0.2, GhostDemo.Rest.Z), Ball: null };
    }

    /**
     * The serve: the ball rests in the hand in front of the paddle, is tossed straight up, and is
     * met as it falls by the paddle pushed forward through it; it bounces on the server's own
     * court, then on the far court.
     */
    private static Serving(Time: number): { Racket: Vec3; Ball: Vec3 | null } {
        const Period = GhostDemo.ServePeriod, Rest = 0.6;
        const T = Time % Period;
        const Hand = new Vec3(0.2, 0.25, TableSpec.HalfLength + 0.25);
        const Behind = Hand.Plus(new Vec3(0, -0.03, 0.3));
        const Up = Math.sqrt(2 * -Air.Gravity.Y * 0.5);
        const Struck = Rest + 2 * Up / -Air.Gravity.Y - 0.12;   // just before it falls back to the hand
        const Toss = (Since: number) => Hand.Plus(new Vec3(0, Up * Since + Air.Gravity.Y * Since * Since / 2, 0));
        const Met = Toss(Struck - Rest);
        const Swing = 0.16;   // the push: from behind the ball to it in this long, then on through
        let Racket = Behind;
        if (T >= Struck - Swing && T < Struck + 0.12) {
            const S = (T - (Struck - Swing)) / Swing;
            Racket = Vec3.Lerp(Behind, Met.Plus(new Vec3(0, -0.03, 0.02)), Math.min(S, 1))
                .Plus(new Vec3(0, 0, -0.25 * Math.max(0, S - 1)));
        } else if (T >= Struck + 0.12) {
            Racket = Vec3.Lerp(Met.Plus(new Vec3(0, -0.03, -0.17)), Behind, Math.min(1, (T - Struck - 0.12) / 0.5));
        }
        if (T < Rest) return { Racket, Ball: Hand };
        if (T < Struck) return { Racket, Ball: Toss(T - Rest) };
        const Own = new Vec3(0.12, BallSpec.Radius, 0.55), Far = new Vec3(-0.05, BallSpec.Radius, -0.85);
        return { Racket, Ball: GhostDemo.Along([{ A: Met, B: Own, Seconds: 0.22, Arc: 0.03 }, { A: Own, B: Far, Seconds: 0.45, Arc: 0.2 }], T - Struck) };
    }

    /**
     * A return: the ball comes from the far end, bounces on the player's side and rises, and the
     * paddle moves forward through it after the bounce, toward Aim's middle if there is one; the
     * ball lands there.
     */
    private static Return(Time: number, Aim: Zone | null): { Racket: Vec3; Ball: Vec3 | null } {
        const Period = 3.0;
        const T = Time % Period;
        const From = new Vec3(-0.2, 0.3, -TableSpec.HalfLength - 0.2);
        const Bounce = new Vec3(-0.22, BallSpec.Radius, 0.6);
        const Met = new Vec3(-0.22, 0.2, TableSpec.HalfLength - 0.15);
        const Lands = Aim === null ? new Vec3(-0.05, BallSpec.Radius, -0.8) : new Vec3((Aim.X0 + Aim.X1) / 2, BallSpec.Radius, (Aim.Z0 + Aim.Z1) / 2);
        const Coming = 0.55, Rising = 0.28, Swing = 0.18, Arrive = Coming + Rising;
        // The paddle starts behind the meeting point, set back along the line to the target, and pushes through toward it.
        const Toward = Lands.Minus(Met).Normalized();
        const Behind = Met.Plus(new Vec3(-Toward.X * 0.3, -0.04, -Toward.Z * 0.3));
        let Racket = Behind;
        if (T >= Arrive - Swing && T < Arrive + 0.12) {
            const S = (T - (Arrive - Swing)) / Swing;
            Racket = Vec3.Lerp(Behind, Met, Math.min(S, 1)).PlusScaled(new Vec3(Toward.X, 0, Toward.Z), 0.22 * Math.max(0, S - 1));
        } else if (T >= Arrive + 0.12) {
            Racket = Vec3.Lerp(Met.PlusScaled(new Vec3(Toward.X, 0, Toward.Z), 0.15), Behind, Math.min(1, (T - Arrive - 0.12) / 0.5));
        }
        const Ball = GhostDemo.Along([
            { A: From, B: Bounce, Seconds: Coming, Arc: 0.25 },
            { A: Bounce, B: Met, Seconds: Rising, Arc: 0.08 },
            { A: Met, B: Lands, Seconds: 0.55, Arc: 0.28 },
        ], T);
        return { Racket, Ball };
    }

    /**
     * A chop, as the game plays it (CursorFollower.CutDrop): the ball comes from the far end,
     * bounces on the player's side, and is let come to the paddle, held open; as it arrives the
     * mouse is pulled back toward the player (down the screen), the paddle holds at the ball and,
     * once the ball has left, follows through down and below where it was, and the ball floats
     * back high and deep.
     */
    private static Chop(Time: number): { Racket: Vec3; Ball: Vec3 | null; Pointer: Vec3 } {
        const Period = 3.4;
        const T = Time % Period;
        const From = new Vec3(0.2, 0.3, -TableSpec.HalfLength - 0.2);
        const Bounce = new Vec3(0.22, BallSpec.Radius, 0.6);
        const Met = new Vec3(0.22, 0.2, TableSpec.HalfLength + 0.05);
        const Lands = new Vec3(0.05, BallSpec.Radius, -0.85);
        const Coming = 0.55, Rising = 0.36, Arrive = Coming + Rising;
        const Pull = 0.2, Pulling = 0.25, Back = 0.6;   // the mouse pulled back this far over this long, from just before the ball arrives
        const PullFrom = Arrive - 0.05;
        const Drawn = T < PullFrom ? 0 : T < PullFrom + Pulling ? (T - PullFrom) / Pulling : Math.max(0, 1 - (T - PullFrom - Pulling) / Back);
        const Pointer = Met.Plus(new Vec3(0, 0, Pull * Drawn));
        // The paddle holds at the ball until it has gone, then drops as far as the mouse was pulled.
        const Below = T < Arrive ? 0 : Pull * Drawn;
        const Racket = Met.Plus(new Vec3(0, -Below, 0));
        const Ball = GhostDemo.Along([
            { A: From, B: Bounce, Seconds: Coming, Arc: 0.25 },
            { A: Bounce, B: Met, Seconds: Rising, Arc: 0.12 },
            { A: Met, B: Lands, Seconds: 0.9, Arc: 0.45 },
        ], T);
        return { Racket, Ball, Pointer };
    }

    /** Where the ball is At seconds along Legs; null once past their end (hidden until the loop starts again). */
    private static Along(Legs: Leg[], At: number): Vec3 | null {
        let T = At;
        for (const Each of Legs) {
            if (T <= Each.Seconds) {
                const S = Math.max(0, T / Each.Seconds);
                return Vec3.Lerp(Each.A, Each.B, S).Plus(new Vec3(0, 4 * Each.Arc * S * (1 - S), 0));
            }
            T -= Each.Seconds;
        }
        return null;
    }
}
