import * as THREE from "three";
import { CursorFollower } from "../../game/control/CursorFollower";
import { ReachEnvelope } from "../../game/control/ReachEnvelope";
import { CameraRig } from "../camera/CameraRig";
import { OnPlane } from "./CursorRay";
import { FaceKeys } from "./FaceKeys";
import { KeyBindings } from "./KeyBindings";
import { TiltSettings } from "./TiltSettings";

/**
 * The mouse and the face keys drive the player's racket. The cursor aims on the hitting plane; a
 * left-button drag belongs to the camera instead. Only a cursor that moved re-aims, so orbiting or
 * zooming under a still mouse leaves the racket where it is. A double-click is the serve's toss:
 * it is passed to whoever SetOnToss names (the rally in play), and does nothing when it is not the
 * player's ball to toss.
 */
export class RacketControl {
    private OnToss: () => void = () => {};

    /** Each held face key's running timer (the hold delay's timeout, then the repeat interval). */
    private readonly Holding = new Map<string, number>();

    constructor(private readonly Hand: CursorFollower,
                private readonly Camera: THREE.PerspectiveCamera,
                private readonly Tilt: TiltSettings = new TiltSettings(),
                private readonly Keys: KeyBindings = new KeyBindings()) {}

    /** Told each double-click on the court: the player's toss. */
    SetOnToss(Listener: () => void): void { this.OnToss = Listener; }

    Attach(Surface: HTMLElement): void {
        Surface.addEventListener("dblclick", Event => {
            Event.preventDefault();
            this.OnToss();
        });
        Surface.addEventListener("pointermove", Event => {
            if (CameraRig.IsOrbiting(Event)) return;
            const Box = Surface.getBoundingClientRect();
            if (Box.width <= 0 || Box.height <= 0) return;
            const X = ((Event.clientX - Box.left) / Box.width) * 2 - 1;
            const Y = -(((Event.clientY - Box.top) / Box.height) * 2 - 1);
            // The fallback is only for a degenerate ray; it keeps the racket where it is.
            this.Hand.AimAt(OnPlane(this.Camera, X, Y, ReachEnvelope.HitY, this.Hand.Pose().Centre));
        });
    }

    /**
     * True if the key was a face key, which the caller should then leave alone. A press turns the
     * face one step of the player's StepDegrees, and a key held past their HoldDelay keeps turning
     * it a step every RepeatEvery ms, so the face turns smoothly while the key is down. The
     * browser's own auto-repeat (Repeat) is not counted, so the speed is the same on every keyboard.
     */
    KeyPressed(Code: string, Repeat = false): boolean {
        const Tap = FaceKeys.Tap(Code, this.Keys);
        if (Tap === null) return false;
        if (Repeat || this.Holding.has(Code)) return true;
        if (Tap === "Reset") { this.Hand.ResetTilt(); return true; }
        const Degrees = this.Tilt.Get("StepDegrees"), Every = this.Tilt.Get("RepeatEvery");
        const Once = () => this.Hand.NudgeTilt(Tap.Up, Tap.Right, Degrees);
        Once();
        const Timer = window.setTimeout(() => this.Holding.set(Code, window.setInterval(Once, Every)), this.Tilt.Get("HoldDelay"));
        this.Holding.set(Code, Timer);
        return true;
    }

    /** True if the key was a face key; a held one stops turning the face. */
    KeyReleased(Code: string): boolean {
        // A key held when it was rebound still stops, though it is no longer a face key.
        const Was = this.Holding.has(Code);
        this.StopHolding(Code);
        if (FaceKeys.Tap(Code, this.Keys) === null) return Was;
        return true;
    }

    /** A window that loses focus never hears its keys come up, so every held key stops turning the face; the tilt stays. */
    ReleaseAll(): void { [...this.Holding.keys()].forEach(Code => this.StopHolding(Code)); }

    private StopHolding(Code: string): void {
        const Timer = this.Holding.get(Code);
        if (Timer === undefined) return;
        // A timeout and an interval share one id space, so either clear stops whichever is running.
        window.clearTimeout(Timer);
        window.clearInterval(Timer);
        this.Holding.delete(Code);
    }
}
