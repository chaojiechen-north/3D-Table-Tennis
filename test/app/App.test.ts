import { expect, test } from "vitest";
import * as THREE from "three";
import { BallState } from "../../src/engine/BallState";
import { SpinVector } from "../../src/engine/SpinVector";
import { Vec3 } from "../../src/engine/math/Vec3";
import { ReachEnvelope } from "../../src/game/control/ReachEnvelope";
import { CameraRig } from "../../src/app/camera/CameraRig";
import { OnPlane } from "../../src/app/input/CursorRay";
import { FaceKeys } from "../../src/app/input/FaceKeys";
import { KeyBindings } from "../../src/app/input/KeyBindings";
import { TiltSettings } from "../../src/app/input/TiltSettings";
import { SpinLine } from "../../src/app/SpinLine";
import { TiltLine } from "../../src/app/TiltLine";
import { Tutorial } from "../../src/app/Tutorial";
import { Point } from "../../src/game/Referee";
import { Check, F } from "../Measure";

// ---- SpinLine: the spin named as the player sees it: topspin and backspin by their sense, sidespin by which way it curves on screen.

const Of = (Velocity: Vec3, Top: number, Side: number) => SpinLine.Describe(new BallState(Vec3.Zero, Velocity, SpinVector.Of(Velocity, Top, Side)));

test("ToppedAndBackspunBallsAreNamed", () => {
    expect(Of(new Vec3(0, 0, -6), 40, 0)).toBe("SPIN   topspin 40 rev/s");
    expect(Of(new Vec3(0, 0, 6), -30, 0)).toBe("SPIN   backspin 30 rev/s");
    expect(Of(new Vec3(0, 0, 6), 0.4, 0)).toBe("SPIN   none");
});

/** Positive sidespin curves to the striker's left: the player's right for a ball coming at them, their left for their own shot. */
test("SidespinSaysWhichWayItCurvesOnScreen", () => {
    expect(Of(new Vec3(0, 0, 6), 0, 30)).toBe("SPIN   sidespin 30 rev/s, curving right");
    expect(Of(new Vec3(0, 0, -6), 0, 30)).toBe("SPIN   sidespin 30 rev/s, curving left");
    expect(Of(new Vec3(0, 0, 6), 10, -30)).toBe("SPIN   topspin 10 rev/s   ·   sidespin 30 rev/s, curving left");
});

// ---- FaceKeys: W/S turn the face down/up and A/D right/left, as the README's Controls table says; Q levels it.

test("EachKeyTiltsTheWayTheReadmeSays", () => {
    expect(FaceKeys.Tap("KeyW")).toEqual({ Up: -1, Right: 0 });
    expect(FaceKeys.Tap("KeyS")).toEqual({ Up: 1, Right: 0 });
    expect(FaceKeys.Tap("KeyA")).toEqual({ Up: 0, Right: 1 });
    expect(FaceKeys.Tap("KeyD")).toEqual({ Up: 0, Right: -1 });
    expect(FaceKeys.Tap("KeyQ")).toBe("Reset");
});

test("OtherKeysAreNotFaceKeys", () => {
    for (const Other of ["KeyR", "KeyH", "Digit1", "ArrowUp"]) expect(FaceKeys.Tap(Other), Other + " is not a face key").toBeNull();
});

/** The HUD gives the tilt in degrees out of the most it may be, then each axis by the way the face turns. */
test("TheTiltLineGivesTheAngleOutOf45", () => {
    expect(TiltLine.Describe({ Up: 0, Right: 0, Total: 0.3 })).toBe("TILT   level");
    expect(TiltLine.Describe({ Up: 0, Right: 20, Total: 20 })).toBe("TILT   20°/45°   ·   right 20°   ·   Q levels");
    expect(TiltLine.Describe({ Up: -35.3, Right: -35.3, Total: 45 })).toBe("TILT   45°/45°   ·   left 35°  down 35°   ·   Q levels");
});

// ---- TiltSettings: the player's tilt step, repeat and hold delay, each held to its range and kept between visits.

function MemoryStore(): Pick<Storage, "getItem" | "setItem"> {
    const Kept = new Map<string, string>();
    return { getItem: Key => Kept.get(Key) ?? null, setItem: (Key, Value) => { Kept.set(Key, Value); } };
}

test("TiltSettingsStartAtTheirDefaultsAndStayInRange", () => {
    const Store = MemoryStore();
    const Tilt = new TiltSettings(Store);
    expect(Tilt.Get("StepDegrees")).toBe(2);
    expect(Tilt.Get("RepeatEvery")).toBe(30);
    expect(Tilt.Get("HoldDelay")).toBe(250);
    Tilt.Set("StepDegrees", 9);       // the owner's range is 1 to 3 degrees
    Tilt.Set("HoldDelay", 400);
    expect(Tilt.Get("StepDegrees")).toBe(3);
    const Again = new TiltSettings(Store);
    expect(Again.Get("StepDegrees")).toBe(3);
    expect(Again.Get("HoldDelay")).toBe(400);
    Again.Reset();
    expect(new TiltSettings(Store).Get("HoldDelay")).toBe(250);
});

test("ABrokenStoredSettingGivesTheDefault", () => {
    const Store = MemoryStore();
    Store.setItem("tiltSettings", "{not json");
    expect(new TiltSettings(Store).Get("RepeatEvery")).toBe(30);
    Store.setItem("tiltSettings", JSON.stringify({ RepeatEvery: "fast" }));
    expect(new TiltSettings(Store).Get("RepeatEvery")).toBe(30);
});

// ---- KeyBindings: the player's keys, swapped rather than doubled, kept between visits.

test("ARebindingSwapsKeysSoNoActionLosesOne", () => {
    const Store = MemoryStore();
    const Keys = new KeyBindings(Store);
    expect(Keys.Key("Pause")).toBe("KeyP");
    expect(Keys.Bind("Pause", "KeyQ")).toBe(true);      // Q was Level: Level takes P
    expect(Keys.Key("Pause")).toBe("KeyQ");
    expect(Keys.Key("Level")).toBe("KeyP");
    expect(FaceKeys.Tap("KeyP", Keys)).toBe("Reset");
    expect(FaceKeys.Tap("KeyQ", Keys)).toBeNull();
    const Again = new KeyBindings(Store);
    expect(Again.Key("Pause")).toBe("KeyQ");
    expect(Again.Label("Level")).toBe("P");
});

test("CameraViewKeysAndEscCannotBeBound", () => {
    const Keys = new KeyBindings(MemoryStore());
    expect(Keys.Bind("TiltDown", "Digit3")).toBe(false);
    expect(Keys.Bind("TiltDown", "Escape")).toBe(false);
    expect(Keys.Key("TiltDown")).toBe("KeyW");
});

test("StoredBindingsThatClashGoBackToTheDefaults", () => {
    const Store = MemoryStore();
    Store.setItem("keyBindings", JSON.stringify({ Pause: "KeyW" }));   // W is also TiltDown's default
    const Keys = new KeyBindings(Store);
    expect(Keys.Key("Pause")).toBe("KeyP");
    expect(Keys.Key("TiltDown")).toBe("KeyW");
    expect(KeyBindings.LabelOf("BracketLeft")).toBe("[");
    expect(KeyBindings.LabelOf("Space")).toBe("SPACE");
});

// ---- Tutorial: every way the player's serve can fail under [ITTF] 2.6 gets its own plain tip.

test("EachServiceFaultIsExplainedWithWhatToTry", () => {
    const Fault = (Law: string, How: string) => new Point("Far", `${Law}: {Near}'s service was a fault (2.10.1.1); ${How}`);
    const Cases: [Point, string][] = [
        [Fault("2.6.3", "the ball was struck before it was falling"), "still going up"],
        [Fault("2.6.2", "the toss rose 10 cm, less than 16 cm"), "too low"],
        [Fault("2.6.4", "the ball was struck below the playing surface"), "below the table"],
        [Fault("2.6.4", "the ball was struck in front of the end line"), "behind your end"],
        [Fault("2.6.2", "the toss touched the table before it was struck"), "onto the table"],
        [Fault("2.6.2", "the toss was not struck before it touched the floor"), "without being hit"],
        [Fault("2.6.3", "it bounced twice on their own court"), "harder"],
        [Fault("2.6.3", "it did not touch their own court first"), "bounce on your side first"],
        [Fault("2.6.3", "it missed {Far}'s court and touched the floor"), "softer"],
        [Fault("2.6.3", "it missed {Far}'s court"), "softer"],
        [new Point(null, "2.9.1.1: {Near}'s service touched the net"), "let"],
    ];
    let Measured = "";
    let AllRight = true;
    for (const [Called, Expected] of Cases) {
        const Said = Tutorial.Coach(Called);
        const Right = Said.includes(Expected) && !Said.includes("{");
        AllRight &&= Right;
        Measured += `${Expected}: ${Right ? "ok" : "WRONG (" + Said + ")"}; `;
    }
    Check(AllRight, Measured);
});

/** The aiming lesson counts a landing in the target zone, and says which way to swipe for one outside it. */
test("AimingCountsOnlyALandingInTheZone", () => {
    const Won = new Point("Near", "2.10.1.2: {Far} did not return the ball before it touched the floor");
    const Right = Tutorial.Zones[0];
    expect(Tutorial.Judge("Aiming", Won, new Vec3(0.4, 0, -0.8), Right)).toBeNull();
    expect(Tutorial.Judge("Aiming", Won, new Vec3(-0.3, 0, -0.8), Right)).toContain("more to the right");
    expect(Tutorial.Judge("Aiming", Won, new Vec3(0.4, 0, -0.8), Tutorial.Zones[1])).toContain("more to the left");
    expect(Tutorial.Judge("Returns", Won, new Vec3(-0.3, 0, -0.8), null)).toBeNull();
    expect(Tutorial.Judge("Serving", Won, null, null)).toBeNull();
});

/**
 * The chopping lesson (owner, Dec 2026: "make sure to add it to tutorial") counts only a return
 * that landed and was chopped (the racket pulled back as it met the ball, Tutorial.LeastChop or
 * more), and says what to change: pull back for a push, pull harder for a chop that fell short.
 */
test("ChoppingCountsOnlyALandedChop", () => {
    const Won = new Point("Near", "2.10.1.2: {Far} did not return the ball before it touched the floor");
    const Short = new Point("Far", "2.7.1: {Near}'s return touched their own court");
    const Landing = new Vec3(0, 0, -0.5), Chop = Tutorial.LeastChop + 0.5;
    expect(Tutorial.Judge("Chopping", Won, Landing, null, Chop)).toBeNull();
    expect(Tutorial.Judge("Chopping", Won, Landing, null, 0)).toContain("pull the mouse back");
    expect(Tutorial.Judge("Chopping", Short, null, null, Chop)).toContain("Pull back a little harder");
    expect(Tutorial.Judge("Chopping", Short, null, null, 0)).toContain("pull the mouse back");
    expect(Tutorial.Lessons.map(Each => Each.Kind)).toContain("Chopping");
});

/**
 * The owner's ask (December 2026): BACK and NEXT step through the training a lesson at a time,
 * instead of only skipping all of it. BACK stops at the first lesson; NEXT from the last one
 * reaches the end (the congratulations card, at Lessons.length).
 */
test("BackAndNextStepThroughTheLessons", () => {
    const Last = Tutorial.Lessons.length - 1;
    expect(Tutorial.Neighbour(0, -1)).toBe(0);
    expect(Tutorial.Neighbour(0, 1)).toBe(1);
    expect(Tutorial.Neighbour(2, -1)).toBe(1);
    expect(Tutorial.Neighbour(Last, 1)).toBe(Tutorial.Lessons.length);
    expect(Tutorial.Neighbour(Tutorial.Lessons.length, -1)).toBe(Last);
    expect(Tutorial.Neighbour(Tutorial.Lessons.length, 1)).toBe(Tutorial.Lessons.length);
});

test("EachMissedReturnIsExplainedWithWhatToTry", () => {
    const Cases: [Point, string][] = [
        [new Point("Far", "2.10.1.2: {Near} did not return the ball before it touched the floor"), "Missed it"],
        [new Point("Far", "2.10.1.2: the ball bounced twice on {Near}'s court"), "Missed it"],
        [new Point("Far", "2.7.1: {Near}'s return touched their own court"), "harder"],
        [new Point("Far", "2.10.1.3: {Near}'s stroke missed the court; it touched the floor"), "softer"],
        [new Point("Far", "2.10.1.5: {Near} obstructed the ball over their own court"), "bounce"],
    ];
    for (const [Called, Expected] of Cases) expect(Tutorial.CoachReturn(Called), Called.Template).toContain(Expected);
});

// ---- The camera and the cursor: what the Java edition's Xform and CursorRay tests guarded, in a frame that needs no flip.

/**
 * The player view stands behind the near end and looks straight down the table, 33 degrees below
 * level (the owner's default view, Dec 2026); the side views stand where their names say.
 */
test("TheViewsStandWhereTheirNamesSay", () => {
    const Rig = new CameraRig();
    const Player = Rig.Eye(), Looking = Rig.Looking();
    const Down = -Math.asin(Looking.Y) * 180 / Math.PI;
    Rig.View("left");
    const Left = Rig.Eye();
    Rig.View("right");
    const Right = Rig.Eye();
    Check(Player.Z > 4 && Player.Y > 1 && Looking.Z < 0 && Math.abs(Looking.X) < 1e-9 && Math.abs(Down - 33) < 0.5 && Left.X < -7 && Right.X > 7,
          `player at ${Player} looking ${Looking}, ${F(Down, 1)} deg below level; left view at ${Left}; right view at ${Right}`);
});

/** The camera stays where it is unless F turns the follow on; R puts it back without turning it on. */
test("TheFollowCameraIsOffUntilAsked", () => {
    const Rig = new CameraRig();
    const Was = Rig.IsFollowing();
    Rig.ToggleFollow();
    const Turned = Rig.IsFollowing();
    Rig.ToggleFollow();
    Rig.Reset();
    Check(!Was && Turned && !Rig.IsFollowing(), `at start ${Was}, after F ${Turned}, after F and R ${Rig.IsFollowing()}`);
});

/** From the player view, the cursor's left and right are the table's, and further up the screen is further up the table. */
test("TheCursorAimsWhereItPoints", () => {
    const Rig = new CameraRig();
    Rig.Camera.aspect = 16 / 9;
    Rig.Camera.updateProjectionMatrix();
    Rig.Camera.updateMatrixWorld();
    const At = (X: number, Y: number) => OnPlane(Rig.Camera as THREE.PerspectiveCamera, X, Y, ReachEnvelope.HitY, Vec3.Zero);
    const Middle = At(0, -0.4), Left = At(-0.5, -0.4), Right = At(0.5, -0.4), Higher = At(0, -0.1);
    Check(Left.X < Middle.X && Middle.X < Right.X && Higher.Z < Middle.Z && Math.abs(Middle.X) < 1e-9 && Middle.Y === ReachEnvelope.HitY,
          `middle ${Middle}, left ${Left}, right ${Right}, higher up the screen ${Higher}; mirrored by ${F(Left.X + Right.X, 6)}`);
});
