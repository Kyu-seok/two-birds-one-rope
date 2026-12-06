# Two Birds, One Rope

A 2-player co-op voice platformer: two players in different places use their voices to walk and jump together as far as they can along an endless Course.

## Rooms and Runs

**Room**:
The shared space two players are connected to, identified by a Room Code and shareable link. It lasts from the first player joining until both have left and neither can still come back.
_Avoid_: Session, lobby, game, match

**Room Code**:
The short code that identifies a Room, shown alongside its link.

**Run**:
One attempt at the Course, from the countdown until the Run ends. A Room holds many Runs.
_Avoid_: Game, round, match, attempt

**Ready**:
A player's press saying they are set to start the Room's first Run; the countdown starts once both have pressed it. Only a calibrated player can be Ready.
_Avoid_: Start, go

**Again**:
Ready, pressed on the Run End screen to start the next Run.
_Avoid_: Retry, restart

**Paused**:
A Run frozen because a player left mid-Run, waiting a short while for them to come back to their Bird. If they return in time it carries on; if not, it ends as Abandoned.

**Run End**:
How a Run finished: **Fallen** (both Birds dropped off the Course with nothing holding them) or **Abandoned** (a player left and didn't reconnect in time). A single Bird that drops hangs from the Rope and can be brought back up, so it doesn't end the Run.
_Avoid_: Game over, death

## Players and Birds

**Bird**:
The character a player controls; each player has one for the Room, told apart by colour.
_Avoid_: Avatar, player character, Side, P1/P2

**Rope**:
The line joining the two Birds. Each Bird moves freely within its length. On the ground a tight Rope stops the Bird in front, without dragging the one behind; a Bird off the ground hangs and swings from it.
_Avoid_: Tether, chain, leash

**Browser ID**:
The lasting identity of one player's browser. It is how a returning player gets their Bird back, and how a pair is recognised as a Team.
_Avoid_: User ID, account, player ID

**Chat**:
Short text messages the two players in a Room send each other.

**Swing**:
A Bird hanging from the Rope, its partner standing, pushing itself forward along the Rope's arc with a jump-level voice.

**Catch**:
A swinging Bird grabbing a ledge it reaches and standing on it.
_Avoid_: Grab, grapple

**Bonk**:
A Bird jumping into a low ceiling and dropping straight back down. It never hurts; it only cuts the jump short.

**Team**:
A named pair of players, recognised automatically when both players' browsers belong to it. A player can belong to many Teams.
_Avoid_: Crew, party, squad

## Voice

**Loudness**:
The raw level picked up by a player's mic.
_Avoid_: Volume

**Thrust**:
Loudness scaled by Calibration and Sensitivity to between 0 and 1; it sets how fast a Bird walks and how high it jumps. Any sound counts, including talking.
_Avoid_: Power, force, volume

**Calibration**:
Measuring a player's Noise Floor and Full Voice, done once per Room.

**Noise Floor**:
A player's Loudness while silent; it gives zero Thrust.

**Full Voice**:
A player's comfortable strong speaking voice, not a shout; it gives full Thrust.
_Avoid_: Max Yell, max volume

**Sensitivity**:
A player's own setting for how much voice it takes to reach full Thrust.
_Avoid_: Gain, mic volume

## The Course

**Course**:
The whole endless path of one Run, travelled from left to right.
_Avoid_: Level, map, track

**Opening**:
The hand-made first stretch of the Course that teaches the controls. Played only on a Team's first Run unless replayed.
_Avoid_: Tutorial, intro level

**Piece**:
One hand-made building block of the Course, placed in random order after the Opening.
_Avoid_: Chunk, segment, section, level

**Pit**:
A drop in the Course with a floor: a Bird that lands in it is caught there, not Fallen, and climbs or is hauled back out.
_Avoid_: Hole, trap

**Gust**:
Wind that blows in bursts over part of the Course, pushing any Bird there along it or back. It never hurts.
_Avoid_: Wind zone, fan

**Tier**:
A Piece's difficulty: Easy, Medium or Hard. Harder Tiers appear more often with Distance.
_Avoid_: Difficulty level

## Scoring

**Distance**:
How far along the Course the Bird behind got in a Run, in meters; the Run's score. It counts from where the random Pieces begin, so the start and the Opening are 0 m.
_Avoid_: Height, progress, score

**Team History**:
Every Run a Team has finished, with its Distance and Run End.

**Top 10**:
The ten longest Distances across all Teams.
_Avoid_: Leaderboard, high scores

## Checking Pieces

**Human Model**:
A simulated player with a real player's flaws: lag, a voice that misses the level it aims for, and reactions that are late and never in step with the partner's. Pieces are checked by pairs of them instead of by people.
_Avoid_: Bot, AI player, scripted player

**Fair**:
A Piece is Fair when pairs of Human Models cross it often enough for its Tier.
_Avoid_: Passable, possible, beatable

**Thrust window**:
The range of Thrust that a flawless pair can cross a Piece with. A Piece is only as Fair as its window is wide compared with how far a real voice misses, measured in Thrust.
_Avoid_: Margin, tolerance, sweet spot

**Teeth**:
A Piece has Teeth when careless pairs of Human Models (too loud, too soft, badly timed, or not together) fail it most of the time. A Piece needs to be both Fair and have Teeth.
_Avoid_: Challenge, difficulty

**Voice Test**:
A one-player check of how closely a real voice hits the Thrust it aims for in a jump. Its results set the Human Model's voice flaws.
_Avoid_: Accuracy test, calibration test

**Hup**:
One short burst of voice aimed at a jump at a target Thrust. Its peak is the highest Thrust while it can still shape the jump. A Voice Test is a run of hups.
_Avoid_: Shout, attempt, trial

**Spread**:
How far one player's jump peaks scatter around their own average at one target, in Thrust. It is what the Human Model's voice misses by.
_Avoid_: Error, accuracy, noise

**Bias**:
How far one player's average jump peak sits from the target, in Thrust. A player can learn it away, so the Human Model leaves it out.
_Avoid_: Offset, error
