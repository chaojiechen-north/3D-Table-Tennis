/**
 * Which key does what, as the player has set it in the control settings and as the browser keeps
 * it (owner, Dec 2026: "add hotkeys and settings"). Keys are KeyboardEvent.code values, so a
 * binding sits in the same place on any keyboard layout. The camera views stay on 1 to 8.
 */
export type KeyAction =
    | "TiltDown" | "TiltUp" | "TiltRight" | "TiltLeft" | "Level"
    | "NextPoint" | "Slower" | "Faster" | "Pause" | "Follow" | "HideUi" | "Match" | "ResetCamera";

export interface KeyActionInfo {
    readonly Default: string;
    /** What the action does, as the settings list and the legend name it. */
    readonly Name: string;
}

export class KeyBindings {
    static readonly Actions: Record<KeyAction, KeyActionInfo> = {
        TiltDown: { Default: "KeyW", Name: "Face down" },
        TiltUp: { Default: "KeyS", Name: "Face up" },
        // Right is reversed from the usual at the owner's request: A turns the face right.
        TiltRight: { Default: "KeyA", Name: "Face right" },
        TiltLeft: { Default: "KeyD", Name: "Face left" },
        Level: { Default: "KeyQ", Name: "Level the face" },
        NextPoint: { Default: "Space", Name: "Next point" },
        Slower: { Default: "BracketLeft", Name: "Slower" },
        Faster: { Default: "BracketRight", Name: "Faster" },
        Pause: { Default: "KeyP", Name: "Pause" },
        Follow: { Default: "KeyF", Name: "Follow camera" },
        HideUi: { Default: "KeyH", Name: "Hide the HUD" },
        Match: { Default: "KeyM", Name: "Match page" },
        ResetCamera: { Default: "KeyR", Name: "Reset camera" },
    };

    /** Keys that stay the game's own: the camera views, and Esc, which cancels a rebinding. */
    static readonly Reserved = new Set(["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Escape"]);

    private static readonly StorageKey = "keyBindings";

    private readonly Keys: Record<KeyAction, string>;
    private readonly Listeners: (() => void)[] = [];

    constructor(private readonly Store: Pick<Storage, "getItem" | "setItem"> | null = KeyBindings.Browser()) {
        this.Keys = KeyBindings.Defaults();
        let Saved: Partial<Record<KeyAction, unknown>> = {};
        try { Saved = JSON.parse(this.Store?.getItem(KeyBindings.StorageKey) ?? "{}") ?? {}; } catch { /* use the defaults */ }
        // A stored binding counts only if it is a usable key no other action already holds.
        for (const Action of KeyBindings.All()) {
            const Code = Saved[Action];
            if (typeof Code === "string" && KeyBindings.Bindable(Code)) this.Keys[Action] = Code;
        }
        const Seen = new Set<string>();
        for (const Action of KeyBindings.All()) {
            if (Seen.has(this.Keys[Action])) { this.Restore(); break; }
            Seen.add(this.Keys[Action]);
        }
    }

    static All(): KeyAction[] { return Object.keys(KeyBindings.Actions) as KeyAction[]; }

    static Defaults(): Record<KeyAction, string> {
        const Made = {} as Record<KeyAction, string>;
        for (const Action of KeyBindings.All()) Made[Action] = KeyBindings.Actions[Action].Default;
        return Made;
    }

    /** True for a key an action may be bound to. */
    static Bindable(Code: string): boolean { return Code !== "" && !KeyBindings.Reserved.has(Code); }

    /** The key bound to Action. */
    Key(Action: KeyAction): string { return this.Keys[Action]; }

    /** The action bound to Code, or null. */
    ActionOf(Code: string): KeyAction | null {
        for (const Action of KeyBindings.All()) if (this.Keys[Action] === Code) return Action;
        return null;
    }

    /**
     * Binds Code to Action. A key another action held swaps over to it, so the two trade keys and
     * no action is left without one. False if Code can't be bound (a camera-view key or Esc).
     */
    Bind(Action: KeyAction, Code: string): boolean {
        if (!KeyBindings.Bindable(Code)) return false;
        const Holder = this.ActionOf(Code);
        if (Holder !== null && Holder !== Action) this.Keys[Holder] = this.Keys[Action];
        this.Keys[Action] = Code;
        this.Changed();
        return true;
    }

    /** Every key back to its default. */
    Reset(): void {
        this.Restore();
        this.Changed();
    }

    /** Told whenever a binding changes, so the legend and the tutorial name the new keys. */
    OnChange(Listener: () => void): void { this.Listeners.push(Listener); }

    /** The key's name as the HUD prints it: "W", "SPACE", "[". */
    Label(Action: KeyAction): string { return KeyBindings.LabelOf(this.Keys[Action]); }

    static LabelOf(Code: string): string {
        const Named: Record<string, string> = {
            Space: "SPACE", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Comma: ",", Period: ".",
            Slash: "/", Backslash: "\\", Minus: "-", Equal: "=", Backquote: "`", Enter: "ENTER", Tab: "TAB",
            ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", ShiftLeft: "L-SHIFT", ShiftRight: "R-SHIFT",
            ControlLeft: "L-CTRL", ControlRight: "R-CTRL", AltLeft: "L-ALT", AltRight: "R-ALT", CapsLock: "CAPS", Backspace: "BKSP",
        };
        if (Named[Code]) return Named[Code];
        if (/^Key[A-Z]$/.test(Code)) return Code.slice(3);
        if (/^Digit[0-9]$/.test(Code)) return Code.slice(5);
        if (/^Numpad/.test(Code)) return "NUM " + Code.slice(6);
        return Code.toUpperCase();
    }

    private Restore(): void { Object.assign(this.Keys, KeyBindings.Defaults()); }

    private Changed(): void {
        try { this.Store?.setItem(KeyBindings.StorageKey, JSON.stringify(this.Keys)); } catch { /* not kept */ }
        this.Listeners.forEach(Listener => Listener());
    }

    private static Browser(): Storage | null {
        try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
    }
}
