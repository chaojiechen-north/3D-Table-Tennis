import { Vec3 } from "../engine/math/Vec3";
import { Point } from "../game/Referee";
import { KeyBindings } from "./input/KeyBindings";
import { DemoKind, Zone } from "./scene/GhostDemo";

/** What the tutorial watches each frame. */
export interface TutorialState {
    readonly RacketX: number;
    /** The referee's last call, compared by identity: a new one ends an attempt. */
    readonly LastPoint: Point | null;
    /** Where the player's last shot first landed on the far court; null if it hasn't. */
    readonly FarLanding: Vec3 | null;
    /** How hard the player's last shot was chopped (Shot.Cut, m/s); 0 for a push or before any shot. */
    readonly LastCut: number;
}

/** What the tutorial asks of the game. */
export interface TutorialHooks {
    /** A fresh training rally for the lesson: a partner that never returns, and the lesson's balls (serves in hand, or plain feeds). */
    Begin(Lesson: DemoKind): void;
    /** Holds the rally still while a lesson is shown, or lets it run. */
    Hold(On: boolean): void;
    /** The ghost acting out a lesson, or none. */
    Demo(Kind: DemoKind | null): void;
    /** The aiming target on the far court, or none. */
    Zone(Aim: Zone | null): void;
    /** Training on (the HUD down to what the lesson needs, the match and next-point keys off) or off. */
    Training(On: boolean): void;
    /** After training: a fresh match against the computer. */
    Finish(): void;
}

interface Lesson {
    readonly Kind: DemoKind;
    readonly Title: string;
    /** The one line under the title, as the reference's lesson cards put it. */
    readonly Line: string;
    /** How to do it, in a sentence or two, naming the player's keys. */
    How(Keys: KeyBindings): string;
    /** The goal bar's words. */
    readonly Goal: string;
}

/**
 * The tutorial as training (owner, Dec 2026: "put limitations on it and then guide them for it and
 * show a correct way on how to do it", after a reference recording): five short lessons, MOVING,
 * SERVING, RETURNS, AIMING and CHOPPING (owner, Dec 2026). Each opens on a card over the held court, where a see-through ghost
 * paddle acts out the stroke the right way; START hands over, and a goal bar at the top counts two
 * successes ("Serve 2 balls"), with praise for each and a plain tip for each miss. The limits keep
 * it a lesson: the far end never returns the ball, so each attempt ends on its own landing; there
 * is no score; the serving lesson's serves are all the player's and the other lessons' balls are
 * all the plain warm-up feed; the match and next-point keys are off. BACK and NEXT (on the card and
 * the goal bar) step a lesson at a time, so one can be skipped or played again without skipping
 * them all (owner, Dec 2026). Speed control is not taught:
 * it is for development. It shows once on a new browser and again from the TUTORIAL button;
 * "?tutorial=off" keeps it away, "?tutorial" shows it every time.
 */
export class Tutorial {
    readonly Root = document.createElement("div");

    /** Successes each lesson asks for, as the reference's "Serve 2 balls". */
    static readonly Needed = 2;

    /** TUNED: how far either way the paddle must reach to count as having moved to that side, m. */
    static readonly Reach = 0.35;

    /**
     * TUNED: the least cut, m/s (Swing.Cut, from a pull of a little more), that the chopping lesson
     * counts as a chop: a deliberate pull back, not the drift of a racket settling as it meets the
     * ball. Lowered from 0.75 (the owner, December 2026: "make it easier to chop"): a light 0.5 m/s
     * pull counts, leaving some 20 rev/s of backspin.
     */
    static readonly LeastChop = 0.5;

    /** The aiming lesson's targets on the far court, in turn: the player's right half, then their left (the player faces -Z, so right is +X). */
    static readonly Zones: readonly Zone[] = [
        { X0: 0.1, X1: 0.7, Z0: -1.25, Z1: -0.35 },
        { X0: -0.7, X1: -0.1, Z0: -1.25, Z1: -0.35 },
    ];

    private static readonly Praise = ["NICE!", "GREAT!", "PERFECT!", "EXCELLENT!"];

    /** ms the last success shows before the next lesson's card. */
    private static readonly Between = 1400;

    private static readonly DoneKey = "tutorialDone";

    static readonly Lessons: readonly Lesson[] = [
        {
            Kind: "Moving", Title: "MOVING", Line: "Move the mouse to move your paddle", Goal: "Reach both sides",
            How: () => "Your paddle follows the mouse around your end of the table. Move it all the way left, then all the way right.",
        },
        {
            Kind: "Serving", Title: "SERVING", Line: "Toss, then swipe forward as the ball falls", Goal: "Serve 2 balls",
            How: () => "The ball rests in your hand. Double-click to toss it up. As it starts to drop, push the mouse up the screen "
                + "so the paddle moves forward through the ball. It bounces on your side, then must land on theirs.",
        },
        {
            Kind: "Returns", Title: "RETURNS", Line: "Hit the ball after it bounces", Goal: "Return 2 balls",
            How: Keys => "Let the ball bounce on your side: your paddle rises to meet it. Then swipe forward through it, toward the net. "
                + `Watch SPIN (top left): backspin dives off a flat paddle, so hold ${Keys.Label("TiltUp")} to open the face, or chop it back; `
                + `topspin jumps off it, so tap ${Keys.Label("TiltDown")} to close the face.`,
        },
        {
            Kind: "Aiming", Title: "AIMING", Line: "Swipe towards the target", Goal: "Hit 2 zones",
            How: Keys => "The ball goes the way your paddle moves. Swipe forward and toward the glowing zone to land the ball in it. "
                + `${Keys.Label("TiltRight")} / ${Keys.Label("TiltLeft")} turn the face for a little more aim.`,
        },
        {
            Kind: "Chopping", Title: "CHOPPING", Line: "Pull back as you hit for backspin", Goal: "Chop 2 balls",
            How: () => "A chop cuts under the ball and sends it back slow, with heavy backspin. Let the ball bounce and come to your paddle, "
                + "then pull the mouse down the screen, back toward you, just as the paddle meets it: the paddle cuts down and under the ball. "
                + "The harder you pull, the more backspin and the deeper it floats. SPIN (top left) shows how much.",
        },
    ];

    private readonly Intro = Tutorial.Make("div", "training-intro");
    private readonly IntroStep = Tutorial.Make("div", "training-step");
    private readonly IntroTitle = Tutorial.Make("div", "training-title");
    private readonly IntroLine = Tutorial.Make("div", "training-line");
    private readonly IntroHow = Tutorial.Make("div", "training-how");
    private readonly Bar = Tutorial.Make("div", "training-bar");
    private readonly BarGoal = Tutorial.Make("div", "training-goal");
    private readonly Pips = Tutorial.Make("div", "training-pips");
    private readonly Tip = Tutorial.Make("div", "training-tip");
    private readonly Cheer = Tutorial.Make("div", "training-cheer");
    private readonly Congrats = Tutorial.Make("div", "training-intro training-congrats");

    /** BACK and NEXT on the lesson's card and on its goal bar: BACK hides on the first lesson, NEXT says FINISH on the last. */
    private readonly Backs = [Tutorial.Button("◀ BACK", () => this.Step(-1), "training-quiet"), Tutorial.Button("◀ BACK", () => this.Step(-1), "training-quiet")];
    private readonly Nexts = [Tutorial.Button("NEXT ▶", () => this.Step(1), "training-quiet"), Tutorial.Button("NEXT ▶", () => this.Step(1), "training-quiet")];

    private Index = 0;
    private Progress: boolean[] = [];
    private Misses = 0;
    private Playing = false;
    private Finishing = false;
    private Cheers = 0;
    private Last: TutorialState | null = null;
    private CheerTimer = 0;
    private NextTimer = 0;

    constructor(private readonly Keys: KeyBindings,
                private readonly Hooks: TutorialHooks,
                private readonly Store: Pick<Storage, "getItem" | "setItem"> | null = Tutorial.Browser()) {
        this.Root.className = "training";
        this.Root.setAttribute("role", "dialog");
        this.Root.setAttribute("aria-label", "Training");

        const IntroCard = Tutorial.Make("div", "training-card");
        const IntroRow = Tutorial.Make("div", "training-row");
        IntroRow.append(this.Backs[0], Tutorial.Button("SKIP TRAINING", () => this.Close(), "training-quiet"), Tutorial.Button("START", () => this.Play()), this.Nexts[0]);
        IntroCard.append(this.IntroStep, this.IntroTitle, this.IntroLine, this.IntroHow,
                         Tutorial.Make("div", "training-watch", "Watch the see-through paddle: that's the right way to do it."), IntroRow,
                         Tutorial.Make("div", "training-click", "Click anywhere to start"));
        this.Intro.append(IntroCard);
        // A click anywhere on the lesson's card starts it (owner, Dec 2026); its buttons keep their own clicks.
        this.Intro.addEventListener("click", () => this.Play());

        const BarRow = Tutorial.Make("div", "training-row");
        BarRow.append(this.Backs[1], Tutorial.Button("SHOW ME", () => this.ShowLesson(), "training-quiet"), this.Nexts[1],
                      Tutorial.Button("SKIP TRAINING", () => this.Close(), "training-quiet"));
        const BarTop = Tutorial.Make("div", "training-bar-top");
        BarTop.append(this.BarGoal, this.Pips);
        this.Bar.append(BarTop, this.Tip, BarRow);
        this.Tip.setAttribute("role", "status");

        const CongratsCard = Tutorial.Make("div", "training-card");
        CongratsCard.append(Tutorial.Make("div", "training-step", "TRAINING COMPLETE"), Tutorial.Make("div", "training-title", "CONGRATS"),
                            Tutorial.Make("div", "training-line", "You can move, serve, return, aim and chop."),
                            Tutorial.Make("div", "training-how", "Now play a real match against the computer: first to 11, best of 5, serves change every 2 points. "
                                + "The TUTORIAL button (bottom right) plays this training again."));
        const CongratsRow = Tutorial.Make("div", "training-row");
        CongratsRow.append(Tutorial.Button("◀ BACK", () => this.Step(-1), "training-quiet"), Tutorial.Button("PLAY A MATCH", () => this.Close()));
        CongratsCard.append(CongratsRow);
        this.Congrats.append(CongratsCard);

        this.Root.append(this.Intro, this.Bar, this.Cheer, this.Congrats);
        this.Root.hidden = true;
        Keys.OnChange(() => { if (this.IsOpen()) this.Describe(); });
    }

    /** True if this browser has not finished or skipped the training yet. */
    FirstTime(): boolean {
        try { return this.Store?.getItem(Tutorial.DoneKey) !== "1"; } catch { return false; }
    }

    IsOpen(): boolean { return !this.Root.hidden; }

    /** From the first lesson. */
    Open(): void {
        this.Root.hidden = false;
        this.Hooks.Training(true);
        this.Index = 0;
        this.Begin();
    }

    /** Ends the training (finished or skipped) with a fresh match; it won't open by itself again on this browser. */
    Close(): void {
        if (!this.IsOpen()) return;
        this.Root.hidden = true;
        this.Playing = false;
        window.clearTimeout(this.NextTimer);
        this.Hooks.Demo(null);
        this.Hooks.Zone(null);
        this.Hooks.Hold(false);
        this.Hooks.Training(false);
        this.Hooks.Finish();
        try { this.Store?.setItem(Tutorial.DoneKey, "1"); } catch { /* shown again next time */ }
    }

    /**
     * The lesson BACK (By -1) or NEXT (By 1) goes to from lesson Index: never before the first;
     * past the last is the end, Lessons.length, the congratulations card.
     */
    static Neighbour(Index: number, By: number): number {
        return Math.min(Tutorial.Lessons.length, Math.max(0, Index + By));
    }

    /** Called once a frame with what the player is doing: each attempt is judged as it ends. */
    Watch(Now: TutorialState): void {
        if (!this.IsOpen() || !this.Playing) return;
        const Was = this.Last;
        this.Last = Now;
        if (Was === null || this.Finishing) return;
        const Kind = Tutorial.Lessons[this.Index].Kind;
        if (Kind === "Moving") {
            if (Now.RacketX < -Tutorial.Reach && !this.Progress[0]) this.Succeed(0);
            if (Now.RacketX > Tutorial.Reach && !this.Progress[1]) this.Succeed(1);
            return;
        }
        if (Now.LastPoint === Was.LastPoint || Now.LastPoint === null) return;
        const Verdict = Tutorial.Judge(Kind, Now.LastPoint, Now.FarLanding, this.Zone(), Now.LastCut);
        if (Verdict === null) this.Succeed(this.Progress.indexOf(false));
        else this.Miss(Verdict);
    }

    /**
     * One attempt's outcome in a lesson: null for a success, otherwise what to try next. Every
     * attempt ends in a point, since the training partner never returns the ball: a point to the
     * player is a serve or return that landed. Aiming also asks that it landed in Aim; Chopping,
     * that it was chopped (Cut, the shot's Shot.Cut, at least LeastChop).
     */
    static Judge(Kind: DemoKind, Called: Point, FarLanding: Vec3 | null, Aim: Zone | null, Cut = 0): string | null {
        if (Kind === "Serving") return Called.Winner === "Near" ? null : Tutorial.Coach(Called);
        if (Kind === "Chopping") return Tutorial.CoachChop(Called, Cut);
        if (Called.Winner !== "Near") return Tutorial.CoachReturn(Called);
        if (Kind !== "Aiming" || Aim === null) return null;
        if (FarLanding !== null && Tutorial.InZone(FarLanding, Aim)) return null;
        const Centre = (Aim.X0 + Aim.X1) / 2;
        const Way = FarLanding === null ? "toward it" : FarLanding.X < Centre ? "more to the right" : "more to the left";
        return `In, but outside the target. Swipe ${Way}.`;
    }

    /** True if a landing at At is inside Aim (the ball's centre over the zone). */
    static InZone(At: Vec3, Aim: Zone): boolean {
        return At.X >= Aim.X0 && At.X <= Aim.X1 && At.Z >= Aim.Z0 && At.Z <= Aim.Z1;
    }

    /** A faulted or let serve in plain words, with what to try next, from the referee's call. */
    static Coach(Called: Point): string {
        const Why = Called.Template;
        if (Called.Winner === null) return "It touched the net: that's a let. Serve again.";
        if (Why.includes("before it was falling")) return "Too early: you hit it while it was still going up. Wait until it starts to drop.";
        if (Why.includes("touched the floor") && Why.includes("toss")) return "The ball fell without being hit. Push the paddle forward through it as it drops.";
        if (Why.includes("toss touched the table")) return "The ball fell onto the table. Hit it sooner, as it starts to drop.";
        if (Why.includes("in front of the end line")) return "Hit it from behind your end of the table.";
        if (Why.includes("below the playing surface")) return "It dropped below the table before you hit it. Hit it sooner.";
        if (Why.includes("less than")) return "The toss was too low.";
        if (Why.includes("twice on their own court")) return "Too gentle: it bounced twice on your side. Push a little harder.";
        if (Why.includes("did not touch their own court first")) return "It has to bounce on your side first.";
        if (Why.includes("struck the ball twice")) return "The paddle touched it twice. Push through it once, cleanly.";
        if (Why.includes("missed")) return "Too hard or too wide: it missed their side. Push a little softer, and straighter.";
        return Called.Reason({ Near: "you", Far: "the computer" }).replace(/^[0-9.]+: /, "") + ".";
    }

    /**
     * A chopping attempt in plain words: null for a chop that landed, otherwise what to change. A
     * return that wasn't chopped is told to pull back whether or not it landed; a chop that missed
     * is told what its miss was, and since a chop's pull is its power, a short one to pull harder.
     */
    static CoachChop(Called: Point, Cut: number): string | null {
        const Chopped = Cut >= Tutorial.LeastChop;
        if (Called.Winner === "Near" && Chopped) return null;
        const Why = Called.Template;
        if (Why.includes("did not return") && Called.Winner !== "Near" || Why.includes("bounced twice on {Near}"))
            return "Missed it. Move your paddle to where the ball bounces, then pull the mouse back toward you as the ball reaches it.";
        if (!Chopped) return Called.Winner === "Near"
            ? "In, but that was a push, not a chop. Just as the paddle meets the ball, pull the mouse back toward you."
            : "That was a push, not a chop: pull the mouse back toward you just as the paddle meets the ball.";
        if (Why.includes("touched their own court")) return "Chopped, but it fell short. Pull back a little harder: the harder the pull, the deeper it floats.";
        if (Why.includes("missed the court")) return "Chopped, but it missed the table. Pull straight back toward you.";
        return Tutorial.CoachReturn(Called);
    }

    /** A missed return in plain words, with what to try next, from the referee's call. */
    static CoachReturn(Called: Point): string {
        const Why = Called.Template;
        if (Why.includes("did not return") || Why.includes("bounced twice on {Near}")) return "Missed it. Move your paddle to where the ball bounces, and swipe forward through it as it comes up.";
        if (Why.includes("touched their own court")) return "It dropped on your side or into the net. Swipe forward a little harder, toward the net.";
        if (Why.includes("missed the court")) return "Too hard or too wide: it missed the table. Swipe a little softer, and straighter.";
        if (Why.includes("obstructed")) return "Too soon: let the ball bounce on your side before you hit it.";
        if (Why.includes("struck the ball twice")) return "The paddle touched it twice. Swipe through it once, cleanly.";
        if (Called.Winner === null) return "No point that time. Try the next one.";
        return Called.Reason({ Near: "you", Far: "the computer" }).replace(/^[0-9.]+: /, "") + ".";
    }

    /** The lesson's start: a fresh training rally, its target, then its card. */
    private Begin(): void {
        this.Progress = new Array(Tutorial.Needed).fill(false);
        this.Misses = 0;
        this.Finishing = false;
        this.Congrats.hidden = true;
        this.Hooks.Begin(Tutorial.Lessons[this.Index].Kind);
        this.Hooks.Zone(this.Zone());
        this.ShowLesson();
    }

    /** The lesson's card over the held court, the ghost acting out the stroke. */
    private ShowLesson(): void {
        this.Playing = false;
        this.Hooks.Hold(true);
        this.Hooks.Demo(Tutorial.Lessons[this.Index].Kind);
        this.Describe();
        this.Intro.hidden = false;
        this.Bar.hidden = true;
    }

    /** START: the court is the player's, with the goal bar. */
    private Play(): void {
        if (this.Intro.hidden) return;
        this.Intro.hidden = true;
        this.Hooks.Demo(null);
        this.Hooks.Hold(false);
        this.Last = null;
        this.Playing = true;
        this.SetTip("");
        this.Describe();
        this.Bar.hidden = false;
    }

    private Succeed(Slot: number): void {
        if (Slot < 0) return;
        this.Progress[Slot] = true;
        this.Misses = 0;
        this.SetTip("");
        this.ShowCheer(Tutorial.Praise[this.Cheers++ % Tutorial.Praise.length]);
        this.Describe();
        if (this.Progress.every(Each => Each)) {
            this.Finishing = true;
            this.NextTimer = window.setTimeout(() => this.Next(), Tutorial.Between);
        } else if (Tutorial.Lessons[this.Index].Kind === "Aiming") {
            this.Hooks.Zone(this.Zone());
        }
    }

    private Miss(Tip: string): void {
        this.Misses++;
        this.SetTip(this.Misses >= 2 ? Tip + "  SHOW ME plays the demo again." : Tip);
    }

    private Next(): void { this.GoTo(this.Index + 1); }

    /** BACK or NEXT: the lesson before or after this one, from its card; NEXT from the last is the end. */
    private Step(By: number): void { this.GoTo(Tutorial.Neighbour(this.Index, By)); }

    /** Lesson Index from its start (a lesson already under way is left, its success not waited for); Lessons.length is the end. */
    private GoTo(Index: number): void {
        if (!this.IsOpen()) return;
        window.clearTimeout(this.NextTimer);
        this.Index = Index;
        if (Index < Tutorial.Lessons.length) { this.Begin(); return; }
        this.Playing = false;
        this.Finishing = false;
        this.Intro.hidden = this.Bar.hidden = true;
        this.Hooks.Demo(null);
        this.Hooks.Zone(null);
        this.Hooks.Hold(true);
        this.Congrats.hidden = false;
    }

    /** The aiming lesson's current target (the next one not yet hit); null in the other lessons. */
    private Zone(): Zone | null {
        if (Tutorial.Lessons[this.Index].Kind !== "Aiming") return null;
        const Done = this.Progress.filter(Each => Each).length;
        return Tutorial.Zones[Math.min(Done, Tutorial.Zones.length - 1)];
    }

    /** The card's and the bar's words for the current lesson. */
    private Describe(): void {
        if (this.Index >= Tutorial.Lessons.length) return;   // the end: its card has no lesson's words
        const Lesson = Tutorial.Lessons[this.Index];
        this.IntroStep.textContent = `TRAINING  ·  ${this.Index + 1} / ${Tutorial.Lessons.length}`;
        this.IntroTitle.textContent = Lesson.Title;
        this.IntroLine.textContent = Lesson.Line;
        this.IntroHow.textContent = Lesson.How(this.Keys);
        this.BarGoal.textContent = Lesson.Goal;
        const Last = this.Index === Tutorial.Lessons.length - 1;
        for (const Back of this.Backs) Back.hidden = this.Index === 0;
        for (const Next of this.Nexts) Next.textContent = Last ? "FINISH ▶" : "NEXT ▶";
        this.Pips.replaceChildren(...this.Progress.map(Done => Tutorial.Make("span", Done ? "training-pip done" : "training-pip", Done ? "✓" : "")));
    }

    private SetTip(Text: string): void {
        this.Tip.textContent = Text;
        this.Tip.hidden = Text === "";
    }

    /** A word of praise, big in the middle of the court, fading out. */
    private ShowCheer(Word: string): void {
        this.Cheer.textContent = Word;
        this.Cheer.classList.remove("show");
        void this.Cheer.offsetWidth;   // restart the animation
        this.Cheer.classList.add("show");
        window.clearTimeout(this.CheerTimer);
        this.CheerTimer = window.setTimeout(() => this.Cheer.classList.remove("show"), 1200);
    }

    private static Make<K extends keyof HTMLElementTagNameMap>(Tag: K, Class: string, Text = ""): HTMLElementTagNameMap[K] {
        const Made = document.createElement(Tag);
        Made.className = Class;
        if (Text) Made.textContent = Text;
        return Made;
    }

    private static Button(Title: string, Action: () => void, Extra = ""): HTMLButtonElement {
        const Made = document.createElement("button");
        Made.className = "hud-button training-button " + Extra;
        Made.type = "button";
        Made.tabIndex = -1;   // keys belong to the game, never to a focused button
        Made.textContent = Title;
        Made.addEventListener("click", Event => { Event.stopPropagation(); Action(); (Event.currentTarget as HTMLElement).blur(); });
        return Made;
    }

    private static Browser(): Storage | null {
        try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
    }
}
