import { CursorFollower } from "../../game/control/CursorFollower";

/** One setting the player can change: its default, its range and the slider's step. */
export interface TiltSetting {
    readonly Default: number;
    readonly Least: number;
    readonly Most: number;
    readonly Step: number;
}

export type TiltSettingName = "StepDegrees" | "RepeatEvery" | "HoldDelay";

/**
 * How the face keys turn the face, as the player has set them in the control settings and as the
 * browser keeps them: how far each tap or repeat turns it, how often a held key repeats, and how
 * long a key is held before it starts repeating (the "DAS" the owner asked to raise, Dec 2026).
 * Each value is held to its range, so a stored value from an older build can't break the keys.
 */
export class TiltSettings {
    static readonly Settings: Record<TiltSettingName, TiltSetting> = {
        /** Degrees per tap or repeat: 1 to 3, the owner's range. */
        StepDegrees: { Default: CursorFollower.TiltStepDegrees, Least: 1, Most: 3, Step: 0.5 },
        /**
         * TUNED: ms between a held key's repeats. At the default 2 degrees every 30 ms a held key
         * turns the face about 67 degrees a second, so a full 45 takes about 0.7 s after the hold
         * delay: slower than the 9-step tilt's half second, as the owner asked.
         */
        RepeatEvery: { Default: 30, Least: 10, Most: 100, Step: 5 },
        /**
         * TUNED: ms a key is held before it starts repeating, raised from 160 at the owner's
         * request, long enough that a quick tap stays one step.
         */
        HoldDelay: { Default: 250, Least: 100, Most: 600, Step: 10 },
    };

    private static readonly StorageKey = "tiltSettings";

    private readonly Values: Record<TiltSettingName, number>;

    constructor(private readonly Store: Pick<Storage, "getItem" | "setItem"> | null = TiltSettings.Browser()) {
        let Saved: Partial<Record<TiltSettingName, unknown>> = {};
        try { Saved = JSON.parse(this.Store?.getItem(TiltSettings.StorageKey) ?? "{}") ?? {}; } catch { /* use the defaults */ }
        this.Values = { StepDegrees: 0, RepeatEvery: 0, HoldDelay: 0 };
        for (const Name of TiltSettings.Names()) this.Values[Name] = TiltSettings.Held(Name, Number(Saved[Name] ?? NaN));
    }

    static Names(): TiltSettingName[] { return Object.keys(TiltSettings.Settings) as TiltSettingName[]; }

    Get(Name: TiltSettingName): number { return this.Values[Name]; }

    /** Sets one value, held to its range, and keeps it in the browser. */
    Set(Name: TiltSettingName, Value: number): void {
        this.Values[Name] = TiltSettings.Held(Name, Value);
        this.Save();
    }

    /** Every value back to its default. */
    Reset(): void {
        for (const Name of TiltSettings.Names()) this.Values[Name] = TiltSettings.Settings[Name].Default;
        this.Save();
    }

    private Save(): void {
        try { this.Store?.setItem(TiltSettings.StorageKey, JSON.stringify(this.Values)); } catch { /* not kept */ }
    }

    /** A value held to its setting's range; anything not a number gives the default. */
    private static Held(Name: TiltSettingName, Value: number): number {
        const Setting = TiltSettings.Settings[Name];
        return Number.isFinite(Value) ? Math.max(Setting.Least, Math.min(Setting.Most, Value)) : Setting.Default;
    }

    private static Browser(): Storage | null {
        try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
    }
}
