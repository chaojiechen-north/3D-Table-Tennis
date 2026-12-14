import { CursorFollower } from "../game/control/CursorFollower";
import { Point } from "../game/Referee";
import { Score } from "../game/Scoreboard";
import { Other, Side, SideNames } from "../game/Side";
import { CameraRig } from "./camera/CameraRig";
import { KeyAction, KeyBindings } from "./input/KeyBindings";
import { TiltSettingName, TiltSettings } from "./input/TiltSettings";

function Make<K extends keyof HTMLElementTagNameMap>(Tag: K, Class: string, Text = ""): HTMLElementTagNameMap[K] {
    const Made = document.createElement(Tag);
    Made.className = Class;
    if (Text) Made.textContent = Text;
    return Made;
}

function Button(Title: string, Action: () => void): HTMLButtonElement {
    const Made = Make("button", "hud-button", Title);
    Made.type = "button";
    Made.tabIndex = -1;   // keys belong to the game, never to a focused button
    Made.addEventListener("click", Event => { Action(); (Event.currentTarget as HTMLElement).blur(); });
    return Made;
}

/**
 * The HUD: the score, the umpire's last call, the ball's spin, the face's tilt, the game speed, the controls
 * legend, and the camera and display settings. Only working controls are shown.
 */
export class CourtOverlay {
    readonly Root = Make("div", "hud");
    private readonly Spin = Make("div", "hud-chip", "SPIN   none");
    private readonly Speed = Make("div", "hud-chip");
    private readonly Tilt = Make("div", "hud-chip hud-tilt");
    private readonly TiltWords = Make("span", "", "TILT   level");
    private readonly TiltDot: SVGCircleElement;
    private readonly Call = Make("div", "hud-chip hud-call", "FIRST TO 11  ·  BEST OF 5");
    private readonly Board = Make("div", "score");
    private readonly Cells: Record<Side, { Name: HTMLElement; Games: HTMLElement; Points: HTMLElement; Serve: HTMLElement }>;
    private readonly Prompt = Make("div", "hud-chip hud-prompt");
    private readonly Legend = Make("div", "hud-chip hud-legend");
    private readonly BottomRight = Make("div", "hud-bottom-right");
    private ShownServer: Side | null = null;
    private readonly Display = Make("div", "hud-panel");
    private readonly Controls = Make("div", "hud-panel");
    private readonly Views = Make("div", "hud-views");
    private ShownScore: Score | null = null;
    private ShownCall: Point | null = null;
    private Names: SideNames = { Near: "Player", Far: "Computer" };
    private Badges: SideNames = { Near: "YOU", Far: "CPU" };
    private OnMatch: () => void = () => {};
    private OnTutorial: () => void = () => {};

    /** The action whose key the player is choosing, waiting for their next key press; null when not. */
    private Rebinding: KeyAction | null = null;
    private readonly KeyButtons = new Map<KeyAction, HTMLButtonElement>();
    private readonly KeyHint = Make("div", "hud-hint", "Click a key, then press the new one · Esc cancels");

    constructor(Rig: CameraRig, Brightness: { Get: () => number; Set: (Percent: number) => void }, Tilt: TiltSettings,
                private readonly Keys: KeyBindings, private readonly Dev = false) {
        // The tilt dial: the ring is the 45-degree limit, the dot where the face points within it.
        const Svg = "http://www.w3.org/2000/svg";
        const Dial = document.createElementNS(Svg, "svg");
        Dial.setAttribute("viewBox", "-20 -20 40 40");
        Dial.setAttribute("class", "hud-tilt-dial");
        Dial.setAttribute("aria-hidden", "true");
        const Shape = (Tag: string, Attributes: Record<string, string>) => {
            const Made = document.createElementNS(Svg, Tag);
            for (const [Key, Value] of Object.entries(Attributes)) Made.setAttribute(Key, Value);
            Dial.append(Made);
            return Made;
        };
        Shape("circle", { r: "17", class: "ring" });
        Shape("line", { x1: "-17", y1: "0", x2: "17", y2: "0", class: "cross" });
        Shape("line", { x1: "0", y1: "-17", x2: "0", y2: "17", class: "cross" });
        this.TiltDot = Shape("circle", { r: "3.6", class: "dot" }) as SVGCircleElement;
        this.Tilt.append(Dial, this.TiltWords);

        const Row = (Colour: string) => {
            const Line = Make("div", "score-row");
            const Name = Make("div", "score-name");
            const Badge = Make("div", "score-badge");
            const Disc = Make("span", "score-disc");
            Disc.style.background = Colour;
            Badge.append(Disc);
            const Games = Make("div", "score-games", "0"), Points = Make("div", "score-points", "0");
            // A small ball beside the points marks whose serve it is.
            const Serve = Make("div", "score-serve");
            Serve.append(Make("span", ""));
            Line.append(Name, Badge, Games, Points, Serve);
            this.Board.append(Line);
            return { Name, Games, Points, Serve };
        };
        this.Cells = { Near: Row("#c83446"), Far: Row("#253648") };
        this.Board.setAttribute("role", "status");
        const TopLeft = Make("div", "hud-top-left");
        TopLeft.append(this.Board, this.Call, this.Spin, this.Tilt, this.Speed);

        const ViewRow = Make("div", "hud-row");
        ViewRow.append(Button("1  PLAYER", () => Rig.Reset()), Button("2  COURTSIDE", () => Rig.View("courtside")),
                       Button("3  OVERHEAD", () => Rig.View("overhead")), Button("4  REVERSE", () => Rig.View("reverse")),
                       Button("7  HALL", () => Rig.View("hall")), Button("8  RACKET", () => Rig.View("racket")));
        this.Views.append(ViewRow, Make("div", "hud-chip hud-help", "DRAG TO ORBIT   /   SCROLL TO ZOOM   /   5–6 SIDE VIEWS   /   R RESET   /   H HIDE UI"));
        this.Views.hidden = true;

        const Heading = Make("div", "hud-panel-heading");
        const Value = Make("span", "", "");
        Heading.append(Make("span", "", "BRIGHTNESS"), Value);
        const Slider = Make("input", "hud-slider");
        Object.assign(Slider, { type: "range", min: "30", max: "100", step: "1" });
        Slider.setAttribute("aria-label", "Court brightness");
        const Show = () => { Slider.value = String(Brightness.Get()); Value.textContent = `${Math.round(Brightness.Get())}%`; };
        Slider.addEventListener("input", () => { Brightness.Set(Number(Slider.value)); Show(); });
        Show();
        this.Display.append(Heading, Slider, Make("div", "hud-hint", "Dimmer court · HUD stays clear"),
                            Button("RESET TO 75%", () => { Brightness.Set(75); Show(); }));
        this.Display.hidden = true;

        // How the face keys turn the face: each slider is one of TiltSettings, kept in the browser.
        const Labels: Record<TiltSettingName, { Title: string; Unit: string }> = {
            StepDegrees: { Title: "TILT PER STEP", Unit: "°" },
            RepeatEvery: { Title: "HELD: A STEP EVERY", Unit: " ms" },
            HoldDelay: { Title: "HOLD BEFORE REPEAT", Unit: " ms" },
        };
        const Shows: (() => void)[] = [];
        for (const Name of TiltSettings.Names()) {
            const Setting = TiltSettings.Settings[Name];
            const Row = Make("div", "hud-panel-heading");
            const Shown = Make("span", "", "");
            Row.append(Make("span", "", Labels[Name].Title), Shown);
            const Bar = Make("input", "hud-slider");
            Object.assign(Bar, { type: "range", min: String(Setting.Least), max: String(Setting.Most), step: String(Setting.Step) });
            Bar.tabIndex = -1;   // keys belong to the game, never to a focused slider
            Bar.setAttribute("aria-label", Labels[Name].Title.toLowerCase());
            const ShowOne = () => { Bar.value = String(Tilt.Get(Name)); Shown.textContent = `${Tilt.Get(Name)}${Labels[Name].Unit}`; };
            Bar.addEventListener("input", () => { Tilt.Set(Name, Number(Bar.value)); ShowOne(); });
            Bar.addEventListener("change", () => Bar.blur());
            ShowOne();
            Shows.push(ShowOne);
            this.Controls.append(Row, Bar);
        }
        this.Controls.append(Make("div", "hud-hint", `The face tilts up to ${CursorFollower.MostTilt}° in all.`),
                             Button("RESET TILT", () => { Tilt.Reset(); Shows.forEach(Show => Show()); }));

        // The keys: each action's key is a button; click it, then press the key to bind.
        const KeyList = Make("div", "hud-keys");
        for (const Action of KeyBindings.All()) {
            if (!Dev && (Action === "Slower" || Action === "Faster")) continue;   // speed control is for development
            const Key = Button("", () => this.StartRebinding(Action));
            Key.classList.add("hud-key");
            this.KeyButtons.set(Action, Key);
            KeyList.append(Make("span", "", KeyBindings.Actions[Action].Name), Key);
        }
        this.Controls.append(Make("div", "hud-panel-heading hud-panel-section", "KEYS"), KeyList, this.KeyHint,
                             Button("RESET KEYS", () => { this.Rebinding = null; Keys.Reset(); }));
        this.Controls.hidden = true;

        const Toggles = Make("div", "hud-row");
        Toggles.append(Button("TUTORIAL", () => this.OnTutorial()),
                       Button("MATCH", () => this.OnMatch()),
                       Button("CONTROL SETTINGS", () => { this.Controls.hidden = !this.Controls.hidden; }),
                       Button("DISPLAY SETTINGS", () => { this.Display.hidden = !this.Display.hidden; }),
                       Button("CAMERA VIEWS", () => { this.Views.hidden = !this.Views.hidden; }));
        const BottomRight = this.BottomRight;
        BottomRight.append(this.Views, this.Controls, this.Display, Toggles);

        const Legend = this.Legend;
        const ShowKeys = () => {
            const L = (Action: KeyAction) => Keys.Label(Action);
            Legend.textContent = `MOUSE  move racket   ·   DOUBLE-CLICK  toss to serve   ·   ${L("TiltDown")} / ${L("TiltUp")}  face down / up`
                + `   ·   ${L("TiltRight")} / ${L("TiltLeft")}  face right / left   ·   ${L("Level")}  level   ·   ${L("NextPoint")}  next point`
                + (Dev ? `   ·   ${L("Slower")} / ${L("Faster")}  slower / faster` : "") + `   ·   ${L("Pause")}  pause   ·   ${L("Follow")}  follow camera   ·   ${L("Match")}  match`;
            for (const [Action, Key] of this.KeyButtons) Key.textContent = this.Rebinding === Action ? "PRESS A KEY" : Keys.Label(Action);
        };
        Keys.OnChange(ShowKeys);
        this.ShowKeys = ShowKeys;
        ShowKeys();
        this.Prompt.hidden = true;
        this.Root.append(TopLeft, Legend, this.Prompt, BottomRight);
        this.SetOpponent("CPU", "Computer");
    }

    private ShowKeys: () => void = () => {};

    private StartRebinding(Action: KeyAction): void {
        this.Rebinding = this.Rebinding === Action ? null : Action;
        this.KeyHint.textContent = this.Rebinding === null ? "Click a key, then press the new one · Esc cancels"
            : `Press the new key for ${KeyBindings.Actions[Action].Name.toLowerCase()} · Esc cancels`;
        this.ShowKeys();
    }

    /**
     * Offered every key press first: while the player is choosing a key, this one is it (Esc
     * cancels), and the press goes no further. False when no key is being chosen.
     */
    CaptureKey(Code: string): boolean {
        if (this.Rebinding === null) return false;
        const Action = this.Rebinding;
        if (Code !== "Escape" && !this.Keys.Bind(Action, Code)) {
            this.KeyHint.textContent = `${KeyBindings.LabelOf(Code)} is kept for the camera views: pick another key · Esc cancels`;
            return true;
        }
        this.Rebinding = null;
        this.KeyHint.textContent = Code === "Escape" ? "Click a key, then press the new one · Esc cancels"
            : `${KeyBindings.Actions[Action].Name} is now ${KeyBindings.LabelOf(Code)}`;
        this.ShowKeys();
        return true;
    }

    /** The ball's spin in words (SpinLine); called every frame, so the label changes only when the words do. */
    ShowSpin(Line: string): void { if (this.Spin.textContent !== Line) this.Spin.textContent = Line; }

    /**
     * The racket face's tilt: its words (TiltLine), and the dial's dot at the leans Right and Up
     * (each -1 to 1, together within the ring). Called every frame, so the page changes only when they do.
     */
    ShowTilt(Line: string, Right: number, Up: number): void {
        if (this.TiltWords.textContent !== Line) this.TiltWords.textContent = Line;
        const X = (17 * Right).toFixed(1), Y = (-17 * Up).toFixed(1);
        if (this.TiltDot.getAttribute("cx") !== X) this.TiltDot.setAttribute("cx", X);
        if (this.TiltDot.getAttribute("cy") !== Y) this.TiltDot.setAttribute("cy", Y);
    }

    /** The game speed, or that it is paused, set by the game loop when either changes. */
    /**
     * The game speed, or that it is paused or online. Players see only PAUSED and ONLINE MATCH: the
     * speed itself is shown in the developer's build ("?dev") alone.
     */
    ShowSpeed(Line: string): void {
        const Shown = this.Dev ? Line : Line.replace(/^SPEED\s+\d+%(\s+·\s+)?/, "");
        this.Speed.textContent = Shown;
        this.Speed.hidden = Shown === "";
    }

    /**
     * Whose serve it is (null while balls are fed) and what the player is waiting for, e.g.
     * "DOUBLE-CLICK TO SERVE"; an empty Line hides the prompt. Called every frame, so the page
     * changes only when either does.
     */
    ShowService(Server: Side | null, Line: string): void {
        if (Server !== this.ShownServer) {
            this.ShownServer = Server;
            for (const Each of ["Near", "Far"] as Side[]) this.Cells[Each].Serve.classList.toggle("serving", Each === Server);
        }
        if (this.Prompt.textContent !== Line) this.Prompt.textContent = Line;
        this.Prompt.hidden = Line === "";
    }

    ShowDisplaySettings(): void { this.Display.hidden = false; }

    SetOnMatch(Action: () => void): void { this.OnMatch = Action; }

    SetOnTutorial(Action: () => void): void { this.OnTutorial = Action; }

    /**
     * Training on: the HUD comes down to what a lesson needs (the tilt and spin, and the serve
     * prompt); the score, the call, the controls legend and the buttons go until it ends.
     */
    SetTraining(On: boolean): void {
        this.Board.hidden = this.Call.hidden = this.Legend.hidden = this.BottomRight.hidden = On;
    }

    ToggleVisible(): void { this.Root.hidden = !this.Root.hidden; }

    /** The far end's badge on the scoreboard (CPU, or OPP in a match) and its name in the calls. */
    SetOpponent(Badge: string, Name: string): void {
        this.Badges = { Near: "YOU", Far: Badge };
        this.Names = { Near: "Player", Far: Name };
        this.Cells.Near.Name.textContent = this.Badges.Near;
        this.Cells.Far.Name.textContent = this.Badges.Far;
        this.ShownScore = null;   // so the next ShowScore rewrites the call with the new name
    }

    /**
     * The score and the umpire's last call: who won the point and why, or the game or match.
     * Called every frame, so the labels change only when the score or the call does.
     */
    ShowScore(Now: Score, Called: Point | null): void {
        if (this.ShownScore !== null && Now.Equals(this.ShownScore) && Called === this.ShownCall) return;
        this.ShownScore = Now;
        this.ShownCall = Called;
        for (const Each of ["Near", "Far"] as Side[]) {
            this.Cells[Each].Games.textContent = String(Now.Games(Each));
            this.Cells[Each].Points.textContent = String(Now.Points(Each));
        }
        this.Board.setAttribute("aria-label", `You: ${Now.NearGames} games, ${Now.NearPoints} points. Opponent: ${Now.FarGames} games, ${Now.FarPoints} points.`);
        if (Now.MatchWinner !== null) {
            this.Call.textContent = `MATCH TO ${this.Badges[Now.MatchWinner]}  ${Now.Games(Now.MatchWinner)}–${Now.Games(Other(Now.MatchWinner))}`;
        } else if (Now.GameWinner !== null) {
            this.Call.textContent = `GAME TO ${this.Badges[Now.GameWinner]}  ${Now.Points(Now.GameWinner)}–${Now.Points(Other(Now.GameWinner))}`;
        } else if (Called !== null) {
            const Why = Called.Reason(this.Names).replace(/^[0-9.]+: /, "");
            this.Call.textContent = (Called.Winner === null ? "LET" : "POINT TO " + this.Badges[Called.Winner]) + "  ·  " + Why;
        } else {
            // A fresh rally (a new match, or back to practice) has no call yet: don't leave the last one's up.
            this.Call.textContent = "FIRST TO 11  ·  BEST OF 5";
        }
    }
}
