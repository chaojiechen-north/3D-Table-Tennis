import { CursorFollower } from "../game/control/CursorFollower";
import { KeyBindings } from "./input/KeyBindings";

/** What the tutorial watches each frame: where the racket is, its tilt, the player's hits, and whether their toss is due. */
export interface TutorialState {
    readonly RacketX: number;
    readonly RacketZ: number;
    readonly TiltDegrees: number;
    readonly PlayerHits: number;
    readonly AwaitingToss: boolean;
}

interface TutorialStep {
    readonly Title: string;
    /** The step's words, naming the player's own keys. */
    Body(Keys: KeyBindings, Now: TutorialState): string;
    /** True once the player has done what the step asks; a step without it waits for NEXT. */
    Done?(Now: TutorialState, Began: TutorialState, Seen: { MostTilt: number; Travel: number }): boolean;
}

/**
 * The first-run tutorial (owner, Dec 2026: "add a tutorial ... for how to control the ball"): a card
 * at the top of the court that walks the player through moving, tilting, levelling, hitting,
 * serving and the settings, each step moving on by itself once they have done it. It never pauses
 * the game: they learn on the live rally. It shows once on a new browser and again from the
 * TUTORIAL button; "?tutorial=off" keeps it away, "?tutorial" shows it every time.
 */
export class Tutorial {
    readonly Root = document.createElement("div");

    /** TUNED: metres of racket travel that count as having moved it around. */
    private static readonly Travel = 0.6;

    /** TUNED: degrees of tilt that count as having tried the face keys. */
    private static readonly TiltTried = 15;

    /** ms the tick shows before the next step, so the player sees they did it. */
    private static readonly Pause = 700;

    private static readonly DoneKey = "tutorialDone";

    private static readonly Steps: TutorialStep[] = [
        {
            Title: "Move your paddle",
            Body: () => "Move the mouse: your paddle follows it around your end of the table. Sweep it left and right.",
            Done: (_Now, _Began, Seen) => Seen.Travel >= Tutorial.Travel,
        },
        {
            Title: "Tilt the face",
            Body: Keys => `Tap or hold ${Keys.Label("TiltRight")} / ${Keys.Label("TiltLeft")} to turn the face right / left, `
                + `${Keys.Label("TiltDown")} / ${Keys.Label("TiltUp")} to turn it down / up. The TILT dial (top left) shows how far, out of ${CursorFollower.MostTilt}°.`,
            Done: (_Now, _Began, Seen) => Seen.MostTilt >= Tutorial.TiltTried,
        },
        {
            Title: "Level it",
            Body: Keys => `Press ${Keys.Label("Level")} to set the face level again. Hitting the ball levels it too.`,
            Done: Now => Now.TiltDegrees < 0.5,
        },
        {
            Title: "Hit the ball",
            Body: (Keys, Now) => Now.AwaitingToss
                ? "It's your serve. Double-click to toss the ball up, then push the paddle forward through it as it falls."
                : `Wait for the ball to bounce on your side (your paddle rises to it), then swing through it toward the net. `
                    + `${Keys.Label("NextPoint")} puts a new ball in play.`,
            Done: (Now, Began) => Now.PlayerHits > Began.PlayerHits,
        },
        {
            Title: "Aim, power and spin",
            Body: Keys => `The ball goes the way your paddle travels: swipe toward where you want it. Push harder to hit deeper. `
                + `${Keys.Label("TiltRight")} / ${Keys.Label("TiltLeft")} add aim, and swiping across the face adds spin. Hit two more.`,
            Done: (Now, Began) => Now.PlayerHits >= Began.PlayerHits + 2,
        },
        {
            Title: "Make it yours",
            Body: Keys => `CONTROL SETTINGS (bottom right) sets the tilt per step, how fast a held key turns, the hold delay, and every key. `
                + `${Keys.Label("Slower")} / ${Keys.Label("Faster")} change the game speed, ${Keys.Label("Pause")} pauses. That's it: have a rally!`,
        },
    ];

    private readonly Heading = document.createElement("div");
    private readonly Title = document.createElement("div");
    private readonly Body = document.createElement("div");
    private readonly Next = document.createElement("button");
    private Index = 0;
    private Began: TutorialState | null = null;
    private Seen = { MostTilt: 0, Travel: 0 };
    private Last: TutorialState | null = null;
    private Finishing = false;

    constructor(private readonly Keys: KeyBindings, private readonly Store: Pick<Storage, "getItem" | "setItem"> | null = Tutorial.Browser()) {
        this.Root.className = "tutorial";
        this.Root.setAttribute("role", "dialog");
        this.Root.setAttribute("aria-label", "Tutorial");
        this.Heading.className = "tutorial-heading";
        this.Title.className = "tutorial-title";
        this.Body.className = "tutorial-body";
        const Row = document.createElement("div");
        Row.className = "tutorial-row";
        const Skip = Tutorial.Button("SKIP TUTORIAL", () => this.Close());
        this.Next.className = "hud-button tutorial-next";
        this.Next.type = "button";
        this.Next.tabIndex = -1;
        this.Next.addEventListener("click", Event => { (Event.currentTarget as HTMLElement).blur(); this.Advance(); });
        Row.append(Skip, this.Next);
        this.Root.append(this.Heading, this.Title, this.Body, Row);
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
        this.Restart();
    }

    /** Closes it, and it won't open by itself again on this browser. */
    Close(): void {
        this.Root.hidden = true;
        try { this.Store?.setItem(Tutorial.DoneKey, "1"); } catch { /* shown again next time */ }
    }

    /** Called once a frame with what the player is doing; a step they have done moves on by itself. */
    Watch(Now: TutorialState): void {
        if (!this.IsOpen()) return;
        if (this.Began === null) this.Began = Now;
        if (this.Last !== null) this.Seen.Travel += Math.hypot(Now.RacketX - this.Last.RacketX, Now.RacketZ - this.Last.RacketZ);
        this.Seen.MostTilt = Math.max(this.Seen.MostTilt, Now.TiltDegrees);
        const Changed = this.Last === null || this.Last.AwaitingToss !== Now.AwaitingToss;
        this.Last = Now;
        if (Changed) this.Show();
        const Step = Tutorial.Steps[this.Index];
        if (!this.Finishing && Step.Done?.(Now, this.Began, this.Seen)) {
            this.Finishing = true;
            this.Root.classList.add("tutorial-done");
            window.setTimeout(() => this.Advance(), Tutorial.Pause);
        }
    }

    private Advance(): void {
        if (this.Index >= Tutorial.Steps.length - 1) { this.Close(); return; }
        this.Index++;
        this.Restart();
    }

    private Restart(): void {
        this.Began = null;
        this.Last = null;
        this.Seen = { MostTilt: 0, Travel: 0 };
        this.Finishing = false;
        this.Root.classList.remove("tutorial-done");
        this.Show();
    }

    private Show(): void {
        const Step = Tutorial.Steps[this.Index];
        const Now = this.Last ?? { RacketX: 0, RacketZ: 0, TiltDegrees: 0, PlayerHits: 0, AwaitingToss: false };
        this.Heading.textContent = `TUTORIAL  ·  ${this.Index + 1} / ${Tutorial.Steps.length}`;
        this.Title.textContent = Step.Title;
        this.Body.textContent = Step.Body(this.Keys, Now);
        const Last = this.Index === Tutorial.Steps.length - 1;
        this.Next.textContent = Last ? "FINISH" : Step.Done === undefined ? "NEXT" : "SKIP STEP";
    }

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
