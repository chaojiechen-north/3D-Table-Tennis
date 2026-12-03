# Controls redesign: aim, spin, line-up, camera, serve

Date: 2026-12-02. Status: approved by the owner ("Let's test this out").

## Why

The owner found the game hard to control: the ball, spin and angle. They recorded two commercial
table tennis games and their own play, and asked for controls closer to those games while staying
somewhat realistic. Frame-by-frame analysis of the recordings found:

- In the reference game the ball leaves in the direction the mouse moves at contact (its path is
  parallel to the cursor's), and from above it flies straight: only gravity bends it.
- In ours, a left-button drag (how those games swipe) orbits the camera and freezes the racket, so
  the owner's swipes never reached the ball.
- Serve faults cost the owner 5 of 8 lost points in a 103 s session.
- Our follow camera moves through every rally; theirs holds still.
- Our racket must pass within about 7.5 cm of the ball; even Claude's autopilot missed at first.

## Goals

1. **Aim:** the ball leaves exactly the way the racket is swiped at contact (no halving), plus the
   A/D keys' 20 degrees.
2. **Flight:** pace and arc from the swipe, gravity, and a visible but modest spin curve (about 20 to
   30 cm across on a hard swipe, roughly half of today's), so the ball still lands near where it
   was pointed. The owner wants the curve ("adrenaline") and the kick ("realistic"), both.
3. **Bounce:** spin kicks the ball off the table as the physics already does (sidespin sideways,
   topspin forward, backspin checks). No change needed beyond keeping real spin on the ball.
4. **Spin amounts** stay in the measured range for serves (16 to 83 rev/s).
5. **Mouse:** moving or press-and-dragging the mouse moves the racket; the camera orbits with the
   right button (the context menu is suppressed on the court).
6. **Line-up help:** as a ball comes to the player, the racket slides across onto its path, as it
   already rises to its height. The slide never counts as a swipe: aim and spin read only the
   player's own motion. It only closes near misses (a limited reach), so positioning still matters.
7. **Camera:** the player view holds still during rallies by default; F (or `?follow=on`) turns the
   follow back on.
8. **Serve:** more forgiving. The serve assist already lands bounce 1 on the server's court; it now
   also keeps bounce 2 on the receiver's court by adjusting the serve's pace along its direction.
   The line-up help also guides the racket under the falling toss.

## Non-goals

- The tutorial (next piece of work, after the owner tries these controls).
- The computer's play, levels, the HUD's look, online play.

## Anti-goals

- A shot that lands wherever it is struck: misses must stay possible (too hard, too wide, a swipe
  that does not reach the ball).
- Aim or spin changed by help the player did not do (the line-up slide must not aim the ball).

## Approaches considered

- **A. Tune the existing physical shot model (chosen).** Keep `Contact.Bounce` and `ShotAssist`;
  aim at `SwipeFollow` 1, scale the swipe's spin so the Magnus curve is modest, add a line-up
  offset to `CursorFollower` that the swing reading ignores. Keeps the project's "every shot starts
  from real contact physics", and the kick comes free from the existing bounce physics.
- **B. Scripted arcade shots.** Pick a landing spot from the swipe and fly a canned arc with a
  drawn curve. Easiest to make predictable, but throws away the physics the game is built on, and
  the kick would have to be faked too.
- **C. Weaker Magnus for the player's balls only.** Gets the modest curve at full spin, but needs
  the engine to tell whose ball it is, and makes the same spin fly differently for each side.

## Decisions (Claude's calls, owner may correct)

- Curve size is set through the swipe's spin gain rather than the engine's Magnus force, so every
  ball still flies by the same physics.
- Line-up reach of about 35 cm either side, at up to 3 m/s; it only acts while the ball is coming
  to the player.
- The serve's second-bounce help changes pace only, never direction.
- `?server=me` stays for testing.
