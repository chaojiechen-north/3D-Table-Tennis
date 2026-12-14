import { Vec3 } from "../engine/math/Vec3";
import { FixedClock } from "../game/FixedClock";
import { Rally } from "../game/Rally";
import { RallyView } from "../game/RallyView";
import { CursorFollower } from "../game/control/CursorFollower";
import { NetSession } from "../net/NetSession";
import { CameraRig } from "./camera/CameraRig";
import { CourtOverlay } from "./CourtOverlay";
import { TableScene } from "./scene/TableScene";
import { SpinLine } from "./SpinLine";
import { TiltLine } from "./TiltLine";

/**
 * The game's heartbeat, once per animation frame: real time, scaled by the game speed, becomes
 * whole fixed steps of the rally, then the scene is drawn between the last two steps. The game
 * never sees a frame time. What each step's ball struck is passed to the scene for its impact marks.
 */
export class GameLoop {
    /**
     * TUNED: game seconds per real second at launch, 0.65 while the hitting is being developed, at
     * the owner's request (1/2 at first, then 3/4 was too fast); play has run at 4/5 (3/5 was not
     * intense enough). Everything slows alike: the ball, every racket and every pause, so the
     * physics is unchanged, only watched slower. "?speed=" and the [ and ] keys change it.
     */
    static readonly DefaultSpeed = 0.65;

    /** The speeds [ and ] step through, game seconds per real second; the default among them, so it can be stepped back to. */
    private static readonly Speeds = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.65, 0.7, 0.8, 0.9, 1.0];

    private readonly Clock = new FixedClock();
    private GameSpeed = GameLoop.DefaultSpeed;
    private Paused = false;

    /** The link to the other machine in a match, or null against the computer. */
    private Net: NetSession | null = null;
    private OnOpponentLost: () => void = () => {};

    /** The player's hits so far, every rally counted: the tutorial watches it. */
    private Hits = 0;
    private OnFrame: () => void = () => {};

    /** Where the ball first landed on the far court since the player's last hit; null before it has. */
    private FarLanding: Vec3 | null = null;

    /** The tutorial holds the rally still while it shows a lesson, without calling it a pause. */
    private Held = false;

    private Before: RallyView;
    private After: RallyView;
    private LastFrame = -1;

    constructor(private Game: Rally,
                private readonly Hand: CursorFollower,
                private readonly World: TableScene,
                private readonly Rig: CameraRig,
                private readonly Hud: CourtOverlay,
                private readonly Render: () => void) {
        Hand.SetStance(Rig.Eye(), Rig.Looking());
        this.Before = this.After = Game.View();
        this.Draw(this.After);
        this.ShowSpeed();
    }

    Start(): void {
        const Frame = (Now: number) => { this.Handle(Now); requestAnimationFrame(Frame); };
        requestAnimationFrame(Frame);
    }

    /** One frame at Now, ms. */
    Handle(Now: number): void {
        const RealSeconds = this.LastFrame < 0 ? 0 : (Now - this.LastFrame) / 1000;
        const Seconds = this.Paused || this.Held ? 0 : RealSeconds * this.GameSpeed;
        this.LastFrame = Now;
        // The follow camera eases on real time, so it stays crisp in slow motion.
        this.Rig.Follow(RealSeconds, this.After.Ball.Position, this.After.Ball.Velocity);
        // Footwork is the camera: the player stands where it is and faces the way it looks.
        this.Hand.SetStance(this.Rig.Eye(), this.Rig.Looking());
        if (this.Net !== null) {
            this.Net.Pump(Seconds);
            if (!this.Net.Connected()) {
                this.Net = null;
                this.ShowSpeed();
                this.OnOpponentLost();
            }
        }
        for (let Due = this.Clock.Advance(Seconds); Due > 0; Due--) {
            this.Before = this.After;
            this.Game.Step();
            this.After = this.Game.View();
            this.World.RecordBall(this.After.Ball, FixedClock.Step);
            this.MarkContacts();
            const Struck = this.Game.LastStep();
            if (Struck.Racket === Rally.PlayerRacket) { this.Hits++; this.FarLanding = null; }
            else if (Struck.Table && Struck.Ball.Position.Z < 0 && this.FarLanding === null) this.FarLanding = Struck.Ball.Position;
        }
        this.Draw(RallyView.Between(this.Before, this.After, this.Clock.Alpha()));
        this.OnFrame();
        // After drawing, so a mark riding on a racket follows where it was just drawn.
        this.World.Advance(Seconds);
        // The tutorial's demonstration keeps the game's pace even while the rally is held for it.
        this.World.Ghost.Advance(this.Paused ? 0 : RealSeconds * this.GameSpeed);
        this.Render();
    }

    /** The rally being played now. */
    Current(): Rally { return this.Game; }

    /** How many times the player has struck the ball, every rally counted. */
    PlayerHits(): number { return this.Hits; }

    /** Where the ball first landed on the far court since the player's last hit; null if it hasn't. */
    FarLandingSinceHit(): Vec3 | null { return this.FarLanding; }

    /** Holds the rally still (true) or lets it run: the tutorial, while it shows a lesson. */
    SetHeld(On: boolean): void { this.Held = On; }

    /** Told once a frame, after drawing: the tutorial checks what the player has done. */
    SetOnFrame(Listener: () => void): void { this.OnFrame = Listener; }

    /** Plays Next from now on, in place of the current rally. */
    SetGame(Next: Rally): void {
        this.Game = Next;
        this.Before = this.After = Next.View();
        this.World.SetRacketCount(this.After.Rackets.length);
    }

    /**
     * Pumps Session every frame from now on (null to stop), and runs OnLost if the other machine goes.
     * A match runs at DefaultSpeed on both machines and can't be paused, since each machine flies
     * the other's strokes on its own clock.
     */
    SetNet(Session: NetSession | null, OnLost: () => void): void {
        this.Net = Session;
        this.OnOpponentLost = OnLost;
        if (Session !== null) {
            this.GameSpeed = GameLoop.DefaultSpeed;
            this.Paused = false;
        }
        this.ShowSpeed();
    }

    /** Leaves the match: hangs up on the other machine, without running its OnLost. */
    EndNet(): void {
        this.Net?.Close();
        this.Net = null;
        this.ShowSpeed();
    }

    /** In a match: the speed is fixed and pausing is off. */
    Online(): boolean { return this.Net !== null; }

    /** Sets the game speed, game seconds per real second, held between the slowest and fastest of Speeds. */
    SetSpeed(Speed: number): void {
        if (this.Online()) return;
        const All = GameLoop.Speeds;
        if (Number.isFinite(Speed)) this.GameSpeed = Math.max(All[0], Math.min(All[All.length - 1], Speed));
        this.ShowSpeed();
    }

    /** The next speed down (Steps -1) or up (+1) from the current one. */
    StepSpeed(Steps: number): void {
        if (this.Online()) return;
        const All = GameLoop.Speeds;
        let Index = 0;
        while (Index < All.length - 1 && All[Index] < this.GameSpeed - 1e-9) Index++;
        if (Steps > 0 && All[Index] <= this.GameSpeed + 1e-9) Index++;
        if (Steps < 0) Index--;
        this.SetSpeed(All[Math.max(0, Math.min(All.length - 1, Index))]);
    }

    TogglePause(): void {
        if (this.Online()) return;
        this.Paused = !this.Paused;
        this.ShowSpeed();
    }

    private ShowSpeed(): void {
        const Speed = this.Paused ? "PAUSED" : `SPEED  ${(this.GameSpeed * 100).toFixed(0)}%`;
        this.Hud.ShowSpeed(this.Online() ? Speed + "  ·  ONLINE MATCH" : Speed);
    }

    /** An impact mark wherever the last step's ball struck the table or a racket, as strong as the contact was hard. */
    private MarkContacts(): void {
        const Struck = this.Game.LastStep();
        if (!Struck.Table && Struck.Racket < 0) return;
        const Ball = this.After.Ball.Position;
        const SpeedChange = this.After.Ball.Velocity.Minus(this.Before.Ball.Velocity).Length();
        if (Struck.Table) this.World.TableImpact(Ball, SpeedChange);
        if (Struck.Racket >= 0) this.World.RacketImpact(Struck.Racket, Ball, SpeedChange);
    }

    private Draw(View: RallyView): void {
        View.Rackets.forEach((Each, Index) => this.World.PoseRacket(Index, Each.Centre, Each.Normal, Each.Roll));
        this.World.PlaceBall(View.Ball.Position);
        this.Hud.ShowSpin(SpinLine.Describe(View.Ball));
        this.Hud.ShowTilt(TiltLine.Describe(this.Hand.TiltDegrees()), this.Hand.RightTilt(), this.Hand.UpTiltNow());
        this.Hud.ShowScore(this.Game.Score(), this.Game.LastPoint());
        const Prompt = !this.Game.Serving() ? ""
            : this.Game.AwaitingToss() ? "DOUBLE-CLICK TO SERVE"
            : this.Game.AwaitingTheirToss() ? (this.Online() ? "OPPONENT TO SERVE" : "COMPUTER TO SERVE") : "";
        this.Hud.ShowService(this.Game.Server(), Prompt);
    }
}
