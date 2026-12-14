import { expect, test } from "vitest";
import { LaunchSolver } from "../../src/engine/LaunchSolver";
import { Vec3 } from "../../src/engine/math/Vec3";
import { Bystander } from "../../src/game/Bystander";
import { CursorFollower } from "../../src/game/control/CursorFollower";
import { ReachEnvelope } from "../../src/game/control/ReachEnvelope";
import { Feeder } from "../../src/game/Feeder";
import { FixedClock } from "../../src/game/FixedClock";
import { Opponent } from "../../src/game/Opponent";
import { RacketAgent } from "../../src/game/RacketAgent";
import { Rally } from "../../src/game/Rally";
import { Point } from "../../src/game/Referee";
import { Check, F } from "../Measure";

/** A ball the player has just struck from their end, landing mid-way down the far court. */
function PlayersShot(): ReturnType<typeof LaunchSolver.AtTarget> {
    return LaunchSolver.AtTarget(new Vec3(0, 0.25, 1.5), new Vec3(0.15, 0, -0.8), 7, 0, 0, FixedClock.Step);
}

/** Plays Ball as the near end's stroke against Partner until the referee calls the point (or 4 s pass). */
function Played(Partner: RacketAgent): { Called: Point | null; Seconds: number } {
    const Game = new Rally(new CursorFollower(ReachEnvelope.Neutral), Partner);
    Game.Launch(PlayersShot(), "Near");
    let Steps = 0;
    while (Game.LastPoint() === null && Steps < 4 * FixedClock.StepsPerSecond) { Game.Step(); Steps++; }
    return { Called: Game.LastPoint(), Seconds: Steps * FixedClock.Step };
}

/**
 * The tutorial's limit (owner, Dec 2026): its partner never returns the ball, so a shot that lands
 * on the far court is a point to the player at once, under [ITTF] 2.10.1.2 (the receiver did not
 * return it). The computer, given the same shot, plays it back.
 */
test("TheTrainingPartnerNeverReturnsALandedBall", () => {
    const Training = Played(new Bystander());
    const Match = Played(new Opponent());
    const Quiet = Training.Called !== null && Training.Called.Winner === "Near" && Training.Called.Template.includes("did not return");
    const Returned = Match.Called === null || Match.Called.Template.startsWith("2.10.1.2: {Near}") || Match.Called.Winner === "Far";
    Check(Quiet && Returned,
          `against the partner: ${Training.Called?.Reason() ?? "no call"} after ${F(Training.Seconds, 2)} s; `
          + `against the computer: ${Match.Called?.Reason() ?? "still in play"} after ${F(Match.Seconds, 2)} s`);
});

test("ATrainingFeederSendsOnlyThePlainBall", () => {
    const Feeds = new Feeder(0);
    const Plain = Feeder.WarmUp();
    for (let Each = 0; Each < 6; Each++) expect(Feeds.Next()).toBe(Plain);
    expect(Feeds.Upcoming().Name).toBe("Warm-up");
    expect(new Feeder().Upcoming().Name).toBe("Warm-up");
});
