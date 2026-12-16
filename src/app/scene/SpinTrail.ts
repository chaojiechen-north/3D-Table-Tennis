import * as THREE from "three";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { BallState } from "../../engine/BallState";
import { BallSpec } from "../../engine/Specs";
import { Vec3 } from "../../engine/math/Vec3";

/**
 * Rainbow strands that show the ball's spin (owner, Dec 2026: "the rainbow trail on the ball for
 * when it spins ... vertical and horizontal"). Marks on a sphere round the ball, in rings from one
 * end of the spin axis to the other, turn about that axis at its true rate (up to TightestTurn),
 * each leaving a coloured strand: topspin and backspin draw a band of loops up and down, sidespin
 * a stack of loops side to side, and a harder spin winds them tighter. A ball with no spin to
 * speak of leaves none, and they fade in with the spin. They glow (added light, fading to nothing
 * along their length), as wide lines a few pixels across.
 */
export class SpinTrail {
    /**
     * The strands' colours, one strand each, round the spectrum: pure hues, so where strands cross
     * their added light mixes to another colour rather than washing out to white.
     */
    private static readonly Colours = ["#ff0000", "#ff7000", "#ffd000", "#00e040", "#0070ff", "#9000ff"];

    /** TUNED: how far the marks ride from the ball's centre, m: well outside it, so the loops read from the player's end. */
    private static readonly Reach = BallSpec.Radius * 3;

    /**
     * TUNED: how far along the spin axis the outermost rings sit, as a share of Reach: the strands
     * lie side by side across the axis, a rainbow band, rather than over one another.
     */
    private static readonly Spread = 0.75;

    /** TUNED: each strand's width on screen, pixels. */
    private static readonly Width = 2.5;

    /** TUNED: how much of the ball's recent flight the strands show, physics steps (0.2 game s). */
    private static readonly Steps = 96;

    /** TUNED: samples a physics step, so even 80 rev/s (a sixth of a turn each step) draws round loops. */
    private static readonly Between = 3;

    /** TUNED, rev/s: strands fade in from FaintRevs and are full at FullRevs; a drift of spin shows nothing. */
    private static readonly FaintRevs = 6;
    private static readonly FullRevs = 25;

    /**
     * TUNED, m: the tightest the strands wind, one turn in this much flight. A slow ball spun hard
     * (a chop's float, a ball rising off the bounce) would wind them so tight that the colours pile
     * into a white smear; past this they turn slower than the ball, as the ball's own print does.
     */
    private static readonly TightestTurn = 0.12;

    /** TUNED: a jump further than this in one step is a new ball (a feed, a serve from the hand), m: the strands start over. */
    private static readonly Jump = 0.2;

    readonly Root = new THREE.Group();
    private readonly Lines: { Line: Line2; Colour: THREE.Color }[] = [];
    /**
     * Per sample: the ball's centre, the plane square to its spin axis (U, V; the axis is U x V),
     * how far the marks had turned, and how strongly it spun.
     */
    private readonly Samples: { Centre: Vec3; U: Vec3; V: Vec3; Phase: number; Strength: number }[] = [];
    private Last: BallState | null = null;
    private Phase = 0;

    constructor() {
        for (const Hex of SpinTrail.Colours) {
            const Line = new Line2(new LineGeometry(), new LineMaterial({
                linewidth: SpinTrail.Width, vertexColors: true, transparent: true, depthWrite: false,
                blending: THREE.AdditiveBlending }));
            Line.frustumCulled = false;
            Line.renderOrder = 1;
            Line.visible = false;
            this.Lines.push({ Line, Colour: new THREE.Color(Hex) });
            this.Root.add(Line);
        }
    }

    /** The ball after a physics step of Seconds: the marks turn on by its spin, and the strands grow. */
    Record(Ball: BallState, Seconds: number): void {
        const From = this.Last;
        this.Last = Ball;
        if (From === null || Ball.Position.Minus(From.Position).Length() > SpinTrail.Jump) { this.Samples.length = 0; return; }
        const Spin = Ball.Spin, Rate = Spin.Length();
        const Revs = Rate / (2 * Math.PI);
        const Strength = SmoothStep(SpinTrail.FaintRevs, SpinTrail.FullRevs, Revs);
        // The marks circle the spin axis: U and V span the plane square to it, U as near straight up
        // as the axis allows (along the flight for a spin about the vertical), so the loops stand
        // steady from step to step.
        let U = Vec3.Zero, V = Vec3.Zero;
        if (Strength > 0) {
            const Axis = Spin.Scale(1 / Rate);
            const Up = Vec3.Up.Minus(Axis.Scale(Axis.Dot(Vec3.Up)));
            U = Up.Length() > 0.3 ? Up.Normalized() : Ball.Velocity.Minus(Axis.Scale(Axis.Dot(Ball.Velocity))).Normalized();
            if (U.IsZero()) U = Axis.Perpendicular();
            V = Axis.Cross(U);
        }
        for (let Each = 1; Each <= SpinTrail.Between; Each++) {
            const Share = Each / SpinTrail.Between;
            const Turning = Math.min(Rate, 2 * Math.PI * Ball.Velocity.Length() / SpinTrail.TightestTurn);
            this.Phase += Turning * Seconds / SpinTrail.Between;
            const Centre = From.Position.Plus(Ball.Position.Minus(From.Position).Scale(Share));
            this.Samples.push({ Centre, U, V, Phase: this.Phase, Strength });
        }
        const Most = SpinTrail.Steps * SpinTrail.Between;
        if (this.Samples.length > Most) this.Samples.splice(0, this.Samples.length - Most);
    }

    /** Draws the strands as the ball's recent flight left them, the oldest end faded out. */
    Draw(): void {
        const Count = this.Samples.length;
        const Shown = Count >= 2 && this.Samples.some(S => S.Strength > 0);
        this.Lines.forEach((Strand, Index) => {
            Strand.Line.visible = Shown;
            if (!Shown) return;
            // Its ring: Along the spin axis, Round it; neighbouring rings a little out of step.
            const Along = SpinTrail.Reach * SpinTrail.Spread * (2 * Index / (this.Lines.length - 1) - 1);
            const Round = Math.sqrt(SpinTrail.Reach * SpinTrail.Reach - Along * Along);
            const Offset = Index * Math.PI / 3;
            const Points = new Float32Array(Count * 3), Tints = new Float32Array(Count * 3);
            for (let At = 0; At < Count; At++) {
                const S = this.Samples[At];
                const Turn = S.Phase + Offset;
                const P = S.Centre.Plus(S.U.Cross(S.V).Scale(Along))
                    .Plus(S.U.Scale(Math.cos(Turn) * Round)).Plus(S.V.Scale(Math.sin(Turn) * Round));
                const Age = At / (Count - 1);
                // Added light: a colour faded toward black fades the strand out.
                const Glow = S.Strength * Age * Age;
                Points.set([P.X, P.Y, P.Z], At * 3);
                Tints.set([Strand.Colour.r * Glow, Strand.Colour.g * Glow, Strand.Colour.b * Glow], At * 3);
            }
            // A wide line's buffers are made by setPositions; a fresh geometry each frame, and the old
            // one disposed, so its buffers are freed on the GPU too.
            const Old = Strand.Line.geometry;
            Strand.Line.geometry = new LineGeometry().setPositions(Points).setColors(Tints);
            Old.dispose();
        });
    }
}

/** 0 below Low, 1 above High, smooth between. */
function SmoothStep(Low: number, High: number, Value: number): number {
    const T = Math.min(1, Math.max(0, (Value - Low) / (High - Low)));
    return T * T * (3 - 2 * T);
}
