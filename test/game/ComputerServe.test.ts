import { test } from "vitest";
import { LaunchSolver } from "../../src/engine/LaunchSolver";
import { Vec3 } from "../../src/engine/math/Vec3";
import { CursorFollower } from "../../src/game/control/CursorFollower";
import { ReachEnvelope } from "../../src/game/control/ReachEnvelope";
import { FixedClock } from "../../src/game/FixedClock";
import { Opponent } from "../../src/game/Opponent";
import { Rally } from "../../src/game/Rally";
import { Serves } from "../../src/game/Serves";
import { Check, F } from "../Measure";

/** The player's racket parked out of every ball's way. */
const Parked = () => new CursorFollower(new Vec3(ReachEnvelope.MaxX, 0, ReachEnvelope.ZFar));

/** A repeatable stand-in for Math.random: a small linear congruential generator. */
function Seeded(Seed: number): () => number {
    let State = Seed;
    return () => { State = (State * 1103515245 + 12345) % 2147483648; return State / 2147483648; };
}

/**
 * The owner's bug (Dec 2026): the computer served while still on its way back from the last
 * rally. A wide ball pulls its racket off to the side, and the next point, the computer's serve,
 * starts there and then. Its toss must come only once its racket is back at its stance, and the
 * ball must leave the racket: struck from where the toss is, within reach of the racket's face, the
 * ball moving no further in that step than its own speed carries it.
 */
test("TheComputerServesOnlyFromItsStanceAndTheBallLeavesItsRacket", () => {
    const Stance = new Opponent().ServeStance();
    let Measured = "";
    let AllRight = true;
    for (const Across of [-0.6, 0.6]) {
        const Game = new Rally(Parked(), new Opponent(), false, Seeded(7));
        Game.SetServing(true);
        Game.SetFixedServer("Far");
        Game.Launch(LaunchSolver.AtTarget(new Vec3(0, 0.25, 1.5), new Vec3(Across, 0, -1.0), 7, 0, 0, FixedClock.Step), "Near");
        let FarthestOff = 0, OffAtToss = Number.NaN, StruckGap = Number.NaN, Jump = Number.NaN;
        // Play the wide ball until the computer's racket is well off to the side, then start the next
        // point at once (as Space does), so the ball goes to its hand while it is still out there.
        for (let Steps = 0; Steps < 3 * FixedClock.StepsPerSecond && Game.View().Rackets[1].Centre.Minus(Stance).Length() < 0.4; Steps++) Game.Step();
        Game.FeedNow();
        let WasHeld = false, Before = Game.View().Ball.Position;
        for (let Steps = 0; Steps < 12 * FixedClock.StepsPerSecond && Number.isNaN(StruckGap); Steps++) {
            Game.Step();
            const View = Game.View(), Racket = View.Rackets[1].Centre;
            if (Game.AwaitingTheirToss()) { WasHeld = true; FarthestOff = Math.max(FarthestOff, Racket.Minus(Stance).Length()); }
            else if (WasHeld && Number.isNaN(OffAtToss)) OffAtToss = Racket.Minus(Stance).Length();
            if (Game.LastStep().Racket === Rally.OpponentRacket && !Number.isNaN(OffAtToss)) {
                StruckGap = View.Ball.Position.Minus(Racket).Length();
                Jump = View.Ball.Position.Minus(Before).Length() - View.Ball.Velocity.Length() * FixedClock.Step;
            }
            Before = View.Ball.Position;
        }
        const Right = FarthestOff > 0.1 && OffAtToss < 1e-3 && StruckGap < 0.05 && Jump < 0.005;
        AllRight &&= Right;
        Measured += `ball wide ${Across > 0 ? "right" : "left"}: racket up to ${F(FarthestOff, 2)} m off its stance with the ball in hand, `
            + `${F(OffAtToss * 1000, 1)} mm off at the toss; struck ${F(StruckGap * 100, 1)} cm from the racket's centre, `
            + `the ball moving ${F(Jump * 1000, 1)} mm beyond its own step there; `;
    }
    Check(AllRight, Measured);
});

/** The owner's ask: the computer's serves are drawn at random, and never the same one twice running. */
test("TheComputersServesAreRandomAndNeverTheSameTwiceRunning", () => {
    const Game = new Rally(Parked(), new Opponent(), false, Seeded(11));
    Game.SetServing(true);
    Game.SetFixedServer("Far");
    const Drawn: string[] = [];
    for (let Each = 0; Each < 40; Each++) { Game.FeedNow(); Drawn.push(Game.ComputerServe()); }
    const Repeats = Drawn.filter((Name, Index) => Index > 0 && Name === Drawn[Index - 1]).length;
    const Kinds = new Set(Drawn).size;
    Check(Repeats === 0 && Kinds === Serves.Presets.length,
          `${Drawn.length} serves drawn: ${Kinds} of ${Serves.Presets.length} kinds, ${Repeats} the same as the one before`);
});
