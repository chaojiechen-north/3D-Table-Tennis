# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A browser table tennis game in TypeScript + Three.js, ported from the Java edition
(https://gitlab.com/Chaojie.Chen.TX/3d-table-tennis-java-edition, Java 21 + JavaFX). Every shot
starts from real contact physics between the swung racket and the ball, and the spin stays the
contact's. At the owner's request, the player's shot direction follows their aim, and its power
follows their forward push (`ShotAssist`). Nothing makes a shot land. `?assist=off` leaves the
player's hits fully physical. The Java edition's `docs/PLAN.md` and `docs/HANDOFF.md` hold the
roadmap's history and the owner's queued requests (see "Open work" below).

## Commands

```bash
npm run dev                          # dev server, http://localhost:5173
npm test                             # all vitest tests (verbose: each prints what it measured)
npx vitest run test/game/Referee.test.ts
npx vitest run -t TopspinDipsAndBackspinFloats
npm run typecheck
npm run build                        # to dist/
npm run relay                        # the match relay on :26780, serving dist/ if built
RUN_KNOWN_FAILING=1 npm test         # include APushingPlayerRallies (see below)
```

No linter or formatter is configured. Visual QA: Playwright (preinstalled in cloud sessions)
against `npm run dev`, with the URL options in the README (`?view=courtside&aim=0.2,1.5&ball=0,0.3,1.0`);
`window.TableTennis` exposes `{ Loop, Rig, Hand, Keys, Guide }` for scripted checks. The tutorial opens on a
fresh browser profile unless the URL pins `aim` or `ball` or says `?tutorial=off`.

## Architecture

Four layers with a one-way dependency: **`app -> net -> game -> engine`**, plus `server/relay.ts`.
Only `app` touches the DOM or Three.js; only `server` touches Node.

- **`src/engine`**: pure ball physics, no game rules.
  - `Flight`: an RK4 step under `Air` (gravity, quadratic drag, Magnus lift with a capped lift coefficient).
    Spin decays by distance flown (`Air.SpinDecayPerMetre`). Drag and lift act on the ball's speed through the
    air, which drifts in the hall's `Air.Draught` (owner, Dec 2026: "a little bit" of wind indoors; 0.3 m/s across the
    table toward +x, a 10 m/s drive drifts ~1.5 cm). `Flight.Step` takes the wind; `Rally.SetWind` holds each table's, and
    a joined machine's `NetSession` turns it half round so both ends fly one ball. Closed-form tests use `Air.StillAir`.
  - `Contact.Bounce`: one impulse solver for every surface: normal restitution plus friction against
    the contact-point slip. Rubber's grip springs back (`Surface.SpringBack`), so incoming spin
    reverses off a racket, and spin about the face's normal is damped.
  - `Collisions.Resolve`: swept tests from the step-start state to the flown state, in a fixed order:
    rackets (any number, in order), then net (netting or cord), then table top (from above only), then floor.
  - `RacketSweep`: a racket's start and end centre over one step; its implied velocity makes a swing hit like a swing.
  - `LaunchSolver`: the launch that lands a ball of a given speed and spin on a spot; `Landing` also serves the AI.
  - `SpinVector`: rev/s of topspin and sidespin relative to the heading, to and from angular velocity.
  - `Specs.ts` is the only source of physical sizes (table, net, ball, racket).
- **`src/game`**: rules, players and controls.
  - `Side` is an *end* of the table, `"Near"` (z > 0, this machine's player) or `"Far"`. Every rule
    is about ends, so a side can hold one player or two.
  - `Rally` is the per-step orchestrator. Racket 0 is this machine's `CursorFollower`; every other
    racket is a `Seat { Side, Agent, Swept }`. `new Rally(Hand)` is practice against `Opponent`;
    `new Rally(Hand, Agent, true)` is networked singles; pass a seat list for anything else.
    `Step()` advances the player, flies the ball, moves every seat, resolves collisions against the
    swept rackets, then asks the `Referee`.
  - `Referee` decides points under the ITTF Laws and cites law numbers. It maps racket index to end
    through the rally's seats. Reasons are templates with `{Near}`/`{Far}` placeholders:
    `Point.Reason(Names)` names them, and `Point.Mirrored()` gives the other end's view. Feeds count
    as the far end's stroke. A stalled rally is a let after 4 s. Doubles order of play (2.8.3) is not judged.
    A served rally (`BeginServe`) is judged under 2.6 first: toss ≥ `LeastToss` (16 cm), struck falling,
    behind the end line; server's court then receiver's; a net-touching good serve is a let (2.9.1.1).
    `BeginServed` starts at the struck service, for a remote server whose machine judged the toss.
  - `Scoreboard` keeps the score by end under ITTF 2.11.1 and 2.12.1: games to 11 (win by 2 from 10-all), best of five.
    It also keeps the order of service (2.13): `Server()` rotates every 2 points, every point from 10-all,
    and the first server alternates by game; the caller draws the match's first server (`SetFirstServer`).
  - Serving (on by default from `main.ts`, `?serve=off` for the drills): the ball rests in the server's
    hand (`Rally.HandOf`); `Rally.Toss()` (a double-click) throws it up `TossRise`; the lift meets the
    falling toss; the player's struck serve goes through `ShotAssist.Serve` then `ServeAssist.Correct`.
    The computer tosses only once its racket has settled at its `ServeStance` (`ReadyToServe`, owner: never on
    its way back), then after `ServeDelay`; it plays one of `Serves.Presets` drawn at random, never the same twice
    running, each solved once from its stance's hand (`Serves.Solve`) to bounce on its own court and then on its
    spot of the player's. Its `ServeStroke` winds back as the toss rises and meets the ball as it falls to
    `HandHeight`, where the serve leaves from the toss itself (`TossedFrom`), at the racket.
  - `Feeder` cycles its five `Drills`, each solved once by `LaunchSolver` (lazily, on first use).
  - `ShotAssist`: the **swing decides the direction**, always (owner, Dec 2026, after a serve swung
    left flew right): `AimOf` = the racket's travel heading, atan(sideways / max(|forward|, `LeastPush`)),
    plus `KeyAim` (18°) × the tapped A/D tilt, within `MostAim`; never blended with the face or the contact. The
    camera counts only through how the mouse moves the racket, so from a corner view a swing up the
    screen goes corner to corner. Power: pace = `PaceAtRest` + `PacePerPush` × `PushAlong` (halfway
    between the swing's speed along its heading and its forward part, "lower it a bit, like in the
    middle") on the arc that lands a `RefPace` ball mid-court. Spin is worked out in the face's frame
    (`FaceHeading`, the camera's way plus the keys), against the ball squared to the face, brushed by
    the swing's part across the face × `SwipeSpin` (2.5), × up to 1 + `GrazeBoost` (0.6) the more the swing
    crosses the face rather than pushing into it (`Graze`: a thin brush spins more), × `Dwell` (1.3, a longer
    contact), read on a tackier rubber (`Tacky`, friction 2.0) so a thin brush isn't cut off by sliding: a swing along the face flies straight, one
    across it curves; in full up to `SpinKnee` (40 rev/s), past it each rev/s takes more swing (`Harder`, `Hardening` 2.5),
    levelling off toward `MaxSidespin` (80 rev/s), so only a fast swipe (4 m/s+) nears it. The curve is left to show. A `Corkscrew` share (0.5) of the
    sidespin is laid about the flight line (`SpinOf`): it bends nothing in the air but bites the table, so
    the bounce snaps the ball further the way it curves. **Chops** (owner, Dec 2026: pull back as the ball
    is met): `Swing.Cut` reads the pull back from the face as a downward cut, brushed × `SwipeSpin` × `Dwell`
    into backspin (about 45 rev/s for a 2 m/s pull), and the cut counts × `ChopCarry` (2.0) toward the
    pace, so an ordinary pull lands mid-court; it levels off, so a chop can't go long. A chop floats: its arc
    clears the net by `ChopFloat` (0.4 m) more at the most cut, so a 2 m/s pull crosses ~35 cm over the tape. `Shot.Cut` records it. **Incoming spin**
    (owner, Dec 2026: "if the opponent applies backspin, I need to hit the ball considering that it's backspin"):
    `Kick` raises or lowers the arc's launch by the contact's own lift: `SpinKickShare` (0.3) of the incoming spin's
    kick off a level face, measured against a ball with `PlainTopRevs` (14 rev/s, a bounce's own roll) so plain balls
    fly as before, plus `FaceKickShare` (0.5) of the face's pitch. Off a level face 30 rev/s of backspin nets; the
    player opens the face (S, about 18°) or chops (a cut of `ChopAnswers`, 1 m/s, answers backspin in full); against
    topspin they close it (W). Rejected by the
    owner: the earlier version's target box, landing search and rescue.
  - `Opponent` (always written for the far end) reacts after `ReactionTime`, moves at `MoveSpeed`,
    steps in for short balls, and aims by scanning face angles through `Aiming` (contact + flight)
    until a return clears the net onto its target. `Mirrored` wraps any far-end agent to play the near end.
  - `RemoteRacket` shows another machine's racket from its pose messages; it is never swept.
  - `RallyView` is the immutable snapshot the screen draws: the ball and `Rackets[]`.
- **`src/net`**: online play. `Message` + `Codec` (one text line each), `NetMirror` (the half turn
  between ends, (x, y, z) → (−x, y, −z), roll negated for poses), `Transport` (+ `MemoryTransport`
  for tests, with latency and jitter), `WebSocketTransport` (a seat in a relay room), `NetSession`
  (pumped every frame), `Relay.ts` (the relay's protocol and room codes).
  - Hitter authority: each machine decides its own player's hits and sends `Hit`; the host
    referees, says whose serve each rally is (`Serve`; or with serving off, spawns a ball toward a
    random end, `Spawn`) and sends each call (`Point`). The server's machine sends its `Toss`. A point
    the host wins is held `RemoteGrace` (0.15 game s) in case the other stroke is still coming.
  - Rooms hold 2 to 5 seats; the relay tags every relayed line with the sender's seat (`From`).
- **`server/relay.ts`**: pairs players by room code and relays lines; serves `dist/` on the same port.
- **`src/app`**: the Three.js shell. `main.ts` is the composition root and reads the URL options.
  `GameLoop` (requestAnimationFrame) turns frame time into whole fixed steps. `camera/CameraRig`
  holds the views, orbit/zoom and the follow camera (off by default; the default view, pitch 33° at 5.15 m, is the owner's). `input/` maps the mouse (`CursorRay`) and the
  face keys to the racket through the player's `KeyBindings` (every action's key, rebindable in Control
  settings, kept in localStorage; `1`-`8` and Esc are reserved). `CourtOverlay` is the HUD (score, call,
  spin, the tilt dial and angle out of 45°, Control/Display settings), `Tutorial` the first-run training (after the owner's reference recording): lessons MOVING, SERVING, RETURNS,
  AIMING, CHOPPING, each a card over the held court (`GameLoop.SetHeld`) where `scene/GhostDemo` acts out the stroke, then a
  goal bar ("Serve 2 balls") judged per point (`Tutorial.Judge`, `Coach`, `CoachReturn`, `CoachChop`: a chop counts from `LeastChop`'s cut); BACK and NEXT step a lesson at a time (`Tutorial.Neighbour`). Its limits: a fresh rally
  per lesson against `game/Bystander` (never returns, so each attempt ends in a point), serves all the player's or
  only the warm-up feed (`Rally.SetFeeds`), no score (`CourtOverlay.SetTraining`), match and next-point keys off.
  `?tutorial` forces it, `?tutorial=off` hides it. Players get no speed control while the game is in development:
  `[`/`]`, the speed readout and `?speed=` need `?dev`.
  `MatchPage` hosts or joins. `scene/` holds
  the geometry and materials; it only reads game state. `scene/SpinTrail` (owner, Dec 2026) draws rainbow strands
  that ride round the ball's spin axis at its true rate, so topspin loops up and down and sidespin side to side.

### Fixed clock

Physics runs only on `FixedClock` steps of 1/480 s, with each frame clamped to 0.25 s. The game
speed (`GameLoop.DefaultSpeed` 0.65 while hitting is in development) slows real time before it
reaches the clock. Every constant in `game` and `engine` is in game seconds. The loop draws
`RallyView.Between(Before, After, Clock.Alpha())`. Game and engine code never see frame time.

### Coordinates

Metres, right-handed, origin at the centre of the table surface, `+Y` up, `+Z` toward the player.
Three.js uses the same frame, so there is no conversion layer (the Java edition's `Xform` existed
only for JavaFX's flipped, scaled space). Never hard-code a size in scene code; read `Specs.ts`.

### Player control chain

1. `CursorRay.OnPlane` meets the cursor ray with the plane at `ReachEnvelope.HitY`.
2. `ReachEnvelope.Clamp` limits it to where the racket may be.
3. `CursorFollower` moves the racket toward it at `TrackSpeed`, eases the face toward its tilt,
   and rolls the grip with `PlayerGrip`. The face tilt is smooth (`FaceKeys`, owner, Dec 2026): each
   tap turns it `StepDegrees` (default 2°, 1 to 3) on its axis (`NudgeTilt`), an opposite tap turns it back, a held key
   repeats every `RepeatEvery` ms after `HoldDelay` ms (`app/input/TiltSettings`, set by the player in Control
   settings and kept in localStorage; the browser's auto-repeat doesn't count). The total tilt is capped at
   `MostTilt` (45°) on both axes together (`SetFaceTilt`). `Q` or the player's hit (`Rally.Step`) sets the face level (`ResetTilt`).
4. The lift: while `Referee.Awaiting("Near")`, `Rally` passes the ball's height to `LiftToward`
   (clamped to `HitY`..`HighestLift`). `?lift=off` disables it.
5. The swing: `Swing.Read` turns the smoothed motion into the contact's swing: forward saturates
   toward `MostForward` (2 m/s), sideways is cut to `SideShare` (25%), vertical passes whole. A pull back
   is not a racket running from the ball but a chop: the contact meets a racket cutting down at `Swing.Cut`
   (the pull on the same saturating curve), so it backspins even with `?assist=off`. The racket remembers its
   strongest pull for `CursorFollower.ChopMemory` (2 × `Swing.Smoothing`, owner: "touch times 2x"): while it is
   not pushing forward, `Stroke()` carries that pull, so a flick just ended still chops. And a pull back never runs
   from the ball: while `Rally` says a bounced ball is within `Rally.CutReach` (0.6 m) and coming (`Cutting`), the
   racket holds where it was and the pull is read as the cut (over `PullSmoothing`, half the swing's); once the ball has gone it follows through
   (`CutFollow`), dropping `CutDrop` × the pull below where it was (owner: on screen, back looks like down).
6. `ShotAssist` replaces the struck ball after a player hit (on by default).
7. The aim help (`Rally.AimPlayer`, off by default, `?aimhelp=0.8`) turns the untouched face toward
   `Aiming.FaceToward`'s face as a bounced ball comes within 0.8 m.

The camera is the player's stance: `GameLoop` calls `Hand.SetStance(Rig.Eye(), Rig.Looking())` every frame.

## Conventions

- **PascalCase for everything**, including methods, fields, parameters and locals, as the Java
  edition writes it (`Game.Step()`, `const PlayerFrom`). Match this; don't "fix" it to camelCase.
- Immutable classes for state (`Vec3`, `BallState`, `RacketPose`, `RallyView`, `Score`), modules of
  functions for stateless helpers (`Flight`, `Contact`, `Aiming`).
- Every hand-chosen constant carries a comment stating its units, tagged `TUNED` when picked by play
  or sweep rather than derived. Values from rules or measurements cite their source (`[ITTF] Laws 2.1`).
- Comments explain the physical or rules reasoning in plain prose. Keep that density.
- Identity matters in the engine: `Contact.Bounce` returns the same instance when the ball is
  separating, and `Collisions` uses `!==` to see whether anything was struck.

## Testing rules

- Physics and rules tests are anchored to published measurements, closed-form laws or ITTF rules,
  never to the code's own output.
- Each test prints the number it measured and passes that same string as the assertion message
  (`Check(Passed, Measured)` in `test/Measure.ts`).
- **Never loosen a test threshold to make a regression pass.** `APushingPlayerRallies` measures
  2.98 against 3, exactly as in the Java edition; it is skipped unless `RUN_KNOWN_FAILING=1`, and
  re-baselining it is the owner's decision.
- The port is checked against the Java edition's measured values: the computer returns 81 of 81
  ordinary shots and 361 of 385 spun ones. A physics change that moves those should be deliberate.

## Open work (from the Java edition's HANDOFF.md)

1. Doubles: order of play (2.8.3) in the `Referee`, and the match code to fill four seats.
