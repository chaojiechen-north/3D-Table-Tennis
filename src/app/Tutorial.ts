import { CursorFollower } from "../game/control/CursorFollower";
import { Point } from "../game/Referee";
import { Side } from "../game/Side";
import { KeyBindings } from "./input/KeyBindings";

/** What the tutorial watches each frame: the racket, its tilt, the player's hits, and where the service stands. */
export interface TutorialState {
    readonly RacketX: number;
    readonly RacketZ: number;
    readonly TiltDegrees: number;
    readonly PlayerHits: number;
    /** Whose serve the rally in progress (or about to start) is; null while balls are fed. */
    readonly Server: Side | null;
    /** The player holds the ball and has yet to toss it. */
    readonly AwaitingToss: boolean;
    /** A service is under way: tossed or struck, and not yet good, a let or a fault. */
    readonly ServiceInFlight: boolean;
    /** The referee's last call, compared by identity: a new one is a new call. */
    readonly LastPoint: Point | null;
}

/** What the tutorial asks of the game: who serves while it runs (null for the usual order), and a fresh match when it ends. */
export interface TutorialHooks {
    ServeFrom(End: Side | null): void;
    FreshMatch(): void;
}

/** The player's progress within one step, counted from the frame the step began. */
interface Counts {
    Travel: number;
    MostTilt: number;
    Tosses: number;
    Strikes: number;
    GoodServes: number;
    Returns: number;
}

interface TutorialStep {
    readonly Title: string;
    /** Who serves during the step: "Near" keeps the ball coming to the player's hand, "Far" to the computer's. */
    readonly Server?: Side;
    /** The step's words, naming the player's own keys. */
    Body(Keys: KeyBindings, Now: TutorialState): string;
    /** True once the player has done what the step asks; a step without it waits for its button. */
    Done?(Seen: Counts, Now: TutorialState): boolean;
}

/**
 * The first-run tutorial (owner, Dec 2026): how to play, and above all how to serve, since that is
 * what new players asked about. A card at the top of the court walks them through moving and
 * tilting the paddle, then the serve one part at a time (toss, strike it falling, land it, aim
 * and spin it), then returning the computer's serve. Each step moves on by itself once they have
 * done it; a faulted serve is explained in plain words from the referee's call. While the serving
 * steps run, the player serves every point. It never pauses the game. It shows once on a new
 * browser and again from the TUTORIAL button; "?tutorial=off" keeps it away, "?tutorial" shows
 * it every time. Speed controls are left out: they are for development, not for players.
 */
export class Tutorial {
    readonly Root = document.createElement("div");

    /** TUNED: metres of racket travel that count as having moved it around. */
    private static readonly Travel = 0.6;

    /** TUNED: degrees of tilt that count as having tried the face keys. */
    private static readonly TiltTried = 15;

    /** ms the tick shows before the next step, so the player sees they did it. */
    private static readonly Pause = 900;

    private static readonly DoneKey = "tutorialDone";

    private static readonly Steps: TutorialStep[] = [
        {
            Title: "Move your paddle",
            Body: () => "Move the mouse: your paddle follows it around your end of the table. Sweep it left and right.",
            Done: Seen => Seen.Travel >= Tutorial.Travel,
        },
        {
            Title: "Tilt the face",
            Body: Keys => `Tap or hold ${Keys.Label("TiltRight")} / ${Keys.Label("TiltLeft")} to turn the face right / left, `
                + `${Keys.Label("TiltDown")} / ${Keys.Label("TiltUp")} to turn it down / up (the dial, top left, goes up to ${CursorFollower.MostTilt}°). `
                + `Then press ${Keys.Label("Level")} to level it again. Hitting the ball levels it too.`,
            Done: (Seen, Now) => Seen.MostTilt >= Tutorial.TiltTried && Now.TiltDegrees < 0.5,
        },
        {
            Title: "Serving 1 of 4: toss the ball",
            Server: "Near",
            Body: (_Keys, Now) => Now.AwaitingToss
                ? "It's your serve. The ball rests in your hand, just in front of your paddle. Double-click anywhere on the court to toss it straight up."
                : "The ball is coming back to your hand for your serve…",
            Done: Seen => Seen.Tosses >= 1,
        },
        {
            Title: "Serving 2 of 4: hit it as it falls",
            Server: "Near",
            Body: (_Keys, Now) => (Now.AwaitingToss ? "Double-click to toss. " : "")
                + "Watch the ball rise and stop. As it starts to drop, push the mouse forward (up the screen) "
                + "so the paddle moves through the ball toward the net. Hitting it while it's still going up is a fault.",
            Done: Seen => Seen.Strikes >= 1,
        },
        {
            Title: "Serving 3 of 4: land it on their side",
            Server: "Near",
            Body: (_Keys, Now) => (Now.AwaitingToss ? "Double-click to toss, then push through it as it falls. " : "")
                + "A serve bounces once on your side, then must clear the net and bounce on theirs. "
                + "The game makes the first bounce land on your side; how far it goes after that is your push: "
                + "too gentle stays on your side, too hard flies long.",
            Done: Seen => Seen.GoodServes >= 1,
        },
        {
            Title: "Serving 4 of 4: aim and spin",
            Server: "Near",
            Body: Keys => "The ball goes the way your paddle moves: push up and to the left to serve left, up and to the right to serve right. "
                + `${Keys.Label("TiltRight")} / ${Keys.Label("TiltLeft")} add more aim. Brush across the ball as you push for sidespin, and watch it curve. `
                + "Land two more serves.",
            Done: Seen => Seen.GoodServes >= 2,
        },
        {
            Title: "Return their serve",
            Server: "Far",
            Body: () => "Now the computer serves. Let the ball bounce on your side (your paddle rises to meet it), "
                + "then swing through it toward the net, the same as a serve: the way you swing is the way it goes.",
            Done: Seen => Seen.Returns >= 1,
        },
        {
            Title: "You're ready",
            Body: () => "That's the game: first to 11, best of 5, serves change every 2 points. "
                + "Press FINISH to start a fresh match. The TUTORIAL button (bottom right) plays this again.",
        },
    ];

    private readonly Heading = document.createElement("div");
    private readonly Title = document.createElement("div");
    private readonly Body = document.createElement("div");
    private readonly Tip = document.createElement("div");
    private readonly Next = document.createElement("button");
    private Index = 0;
    private Seen: Counts = Tutorial.Nothing();
    private Last: TutorialState | null = null;
    private Finishing = false;

    constructor(private readonly Keys: KeyBindings,
                private readonly Hooks: TutorialHooks,
                private readonly Store: Pick<Storage, "getItem" | "setItem"> | null = Tutorial.Browser()) {
        this.Root.className = "tutorial";
        this.Root.setAttribute("role", "dialog");
        this.Root.setAttribute("aria-label", "Tutorial");
        this.Heading.className = "tutorial-heading";
        this.Title.className = "tutorial-title";
        this.Body.className = "tutorial-body";
        this.Tip.className = "tutorial-tip";
        this.Tip.setAttribute("role", "status");
        const Row = document.createElement("div");
        Row.className = "tutorial-row";
        const Skip = Tutorial.Button("SKIP TUTORIAL", () => this.Close());
        this.Next.className = "hud-button";
        this.Next.type = "button";
        this.Next.tabIndex = -1;
        this.Next.addEventListener("click", Event => { (Event.currentTarget as HTMLElement).blur(); this.Advance(false); });
        Row.append(Skip, this.Next);
        this.Root.append(this.Heading, this.Title, this.Body, this.Tip, Row);
        this.Root.hidden = true;
        Keys.OnChange(() => this.Show());
    }

    /** True if this browser has not finished or skipped the tutorial yet. */
    FirstTime(): boolean {
        try { return this.Store?.getItem(Tutorial.DoneKey) !== "1"; } catch { return false; }
    }

    IsOpen(): boolean { return !this.Root.hidden; }

    /** From the first step. */
    Open(): void {
        this.Index = 0;
        this.Root.hidden = false;
        this.Enter();
    }

    /** Closes it, gives the serve back to the usual order with a fresh match, and it won't open by itself again on this browser. */
    Close(): void {
        if (!this.IsOpen()) return;
        this.Root.hidden = true;
        this.Hooks.ServeFrom(null);
        this.Hooks.FreshMatch();
        try { this.Store?.setItem(Tutorial.DoneKey, "1"); } catch { /* shown again next time */ }
    }

    /** Called once a frame with what the player is doing; a step they have done moves on by itself. */
    Watch(Now: TutorialState): void {
        if (!this.IsOpen()) return;
        const Was = this.Last;
        this.Last = Now;
        if (Was === null) { this.Show(); return; }
        const Seen = this.Seen;
        Seen.Travel += Math.hypot(Now.RacketX - Was.RacketX, Now.RacketZ - Was.RacketZ);
        Seen.MostTilt = Math.max(Seen.MostTilt, Now.TiltDegrees);
        const Hit = Now.PlayerHits > Was.PlayerHits;
        if (Was.AwaitingToss && !Now.AwaitingToss) { Seen.Tosses++; this.SetTip(""); }
        // A strike that leaves the service going is a legal one: a fault would have ended it.
        if (Hit && Now.Server === "Near" && Now.ServiceInFlight) Seen.Strikes++;
        // The service ending with no call is a good one: it bounced on the receiver's court.
        if (Was.ServiceInFlight && !Now.ServiceInFlight && Now.LastPoint === Was.LastPoint && Now.Server === "Near") {
            Seen.GoodServes++;
            this.SetTip("Good serve!", true);
        }
        if (Hit && Now.Server === "Far" && !Now.ServiceInFlight) Seen.Returns++;
        if (Now.LastPoint !== Was.LastPoint && Now.LastPoint !== null && Was.ServiceInFlight && Now.Server === "Near")
            this.SetTip(Tutorial.Coach(Now.LastPoint));
        if (Was.AwaitingToss !== Now.AwaitingToss) this.Show();
        const Step = Tutorial.Steps[this.Index];
        if (!this.Finishing && Step.Done?.(Seen, Now)) {
            this.Finishing = true;
            // The next step counts from now, not from when its card shows: a toss struck during the
            // pause still counts for "hit it as it falls".
            this.Seen = Tutorial.Nothing();
            this.Root.classList.add("tutorial-done");
            window.setTimeout(() => this.Advance(true), Tutorial.Pause);
        }
    }

    /**
     * A faulted or let serve in plain words, with what to try next, from the referee's call: the
     * timing of the strike, where it was struck, and how far the serve went.
     */
    static Coach(Called: Point): string {
        const Why = Called.Template;
        const Tip = (Text: string) => "Not quite: " + Text + " Toss again when the ball is back in your hand.";
        if (Called.Winner === null) return "It touched the net: that's a let, no point. Serve again.";
        if (Why.includes("before it was falling")) return Tip("you hit it while it was still going up. Wait until it starts to drop.");
        if (Why.includes("touched the floor") && Why.includes("toss")) return Tip("the ball fell without being hit. Push through it as it drops.");
        if (Why.includes("toss touched the table")) return Tip("the ball fell onto the table. Hit it sooner, as it starts to drop.");
        if (Why.includes("in front of the end line")) return Tip("hit it from behind your end of the table.");
        if (Why.includes("below the playing surface")) return Tip("it dropped below the table before you hit it. Hit it sooner.");
        if (Why.includes("less than")) return Tip("the toss was too low.");
        if (Why.includes("twice on their own court")) return Tip("too gentle: it bounced twice on your side. Push a little harder.");
        if (Why.includes("did not touch their own court first")) return Tip("it has to bounce on your side first.");
        if (Why.includes("struck the ball twice")) return Tip("the paddle touched it twice. Push through it once, cleanly.");
        if (Why.includes("missed")) return Tip("it missed their side. Push a little softer, and straighter toward the table.");
        return Tip(Called.Reason({ Near: "you", Far: "the computer" }).replace(/^[0-9.]+: /, "") + ".");
    }

    private SetTip(Text: string, Good = false): void {
        this.Tip.textContent = Text;
        this.Tip.hidden = Text === "";
        this.Tip.classList.toggle("tutorial-tip-good", Good);
    }

    /** On to the next step; Earned when the player did the last one, so what they did since still counts. */
    private Advance(Earned: boolean): void {
        if (!this.IsOpen()) return;
        if (this.Index >= Tutorial.Steps.length - 1) { this.Close(); return; }
        this.Index++;
        this.Enter(!Earned);
    }

    /** The step's start: its counts from zero (unless carried on from the last step), and the serve given to whoever the step needs. */
    private Enter(Fresh = true): void {
        if (Fresh) { this.Last = null; this.Seen = Tutorial.Nothing(); }
        this.Finishing = false;
        this.Root.classList.remove("tutorial-done");
        this.SetTip("");
        const Step = Tutorial.Steps[this.Index];
        if (Step.Server !== undefined) this.Hooks.ServeFrom(Step.Server);
        this.Show();
    }

    private Show(): void {
        const Step = Tutorial.Steps[this.Index];
        const Now = this.Last ?? { RacketX: 0, RacketZ: 0, TiltDegrees: 0, PlayerHits: 0, Server: null, AwaitingToss: false, ServiceInFlight: false, LastPoint: null };
        this.Heading.textContent = `HOW TO PLAY  ·  ${this.Index + 1} / ${Tutorial.Steps.length}`;
        this.Title.textContent = Step.Title;
        const Words = Step.Body(this.Keys, Now);
        if (this.Body.textContent !== Words) this.Body.textContent = Words;
        const Last = this.Index === Tutorial.Steps.length - 1;
        this.Next.textContent = Last ? "FINISH" : Step.Done === undefined ? "NEXT" : "SKIP STEP";
    }

    private static Nothing(): Counts { return { Travel: 0, MostTilt: 0, Tosses: 0, Strikes: 0, GoodServes: 0, Returns: 0 }; }

    private static Button(Title: string, Action: () => void): HTMLButtonElement {
        const Made = document.createElement("button");
        Made.className = "hud-button";
        Made.type = "button";
        Made.tabIndex = -1;   // keys belong to the game, never to a focused button
        Made.textContent = Title;
        Made.addEventListener("click", Event => { Action(); (Event.currentTarget as HTMLElement).blur(); });
        return Made;
    }

    private static Browser(): Storage | null {
        try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
    }
}
