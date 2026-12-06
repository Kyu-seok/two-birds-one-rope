# Coding standards

Read during code review. Typecheck and tests are enforced by CI and the pre-commit hook, so they aren't repeated here.

## Features that meet

Run states, Distance, Room lifetime and player identity (Browser ID, Calibration, Teams) are read by several features at once. A change to any of them must keep `packages/server/src/scenarios.test.ts` telling the truth: extend an existing story, or add one, showing the change working together with the features that read it. A ticket tested only in isolation is the gap the reviewer looks for.

## Fairness numbers

A rate that `npm run fairness` or the CI gate (`piece-gate.test.ts`) reports, including one quoted in a comment or a note, is scored on tries that played no part in choosing the plan or aim it scores; choosing and scoring on the same tries makes every Piece read Fairer than it is. The 20-try gate and the 200-try report agree on every verdict (ADR 0009).

## Failure tests have a careful twin

A test that a careless move fails on a Piece (too loud, too soft, mistimed) also plays the careful move from the same start and shows it crossing. Without the twin, the failure may come from the script (a Bird walking off the far end, a take-off nowhere near the edge) rather than the hazard.

## Piece comments state the present

A Piece's comment says its own shape, what it teaches or punishes, and why the numbers are what they are. How it used to be belongs in the commit message. Comparisons with other Pieces belong nowhere: retuning one Piece makes the other's comment false.

## Rules the game owns are read from where it owns them

How the game counts a jump (take-off, boost air time, clamping at full Thrust) lives in `stepBird` in `physics.ts`; how the Human Model voices one lives in `voicing.ts`. Code elsewhere that depends on one of these takes it from there, and its test checks against that code (run `stepBird`, call `voicePeak`), not against a figure from a ticket or comment. A test that restates the rule in its own words agrees with whatever the code got wrong.
