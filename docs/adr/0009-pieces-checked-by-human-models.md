# Pieces are checked by simulated players, not playtests

A two-player voice game is too hard to playtest every time a Piece changes, and a perfect scripted crossing proves nothing: the scripts hit an exact Thrust on an exact tick, while a person's voice misses by a few dB and a pair is never in step. So every Piece is played many times by pairs of Human Models (lag, voice error in dB, reaction time, partners out of step), and CI requires each one to be Fair for its Tier (careful pairs cross it often enough) and to have Teeth (careless pairs, as the Piece means to punish, fail it most of the time). Both checks matter: Fair alone would always be met by flattening the Piece, which undoes ADR 0008.

## Considered Options

- **Human playtests:** rejected as the main check, because they need two people in two places for every change. They still decide whether the Human Model is right.
- **Reinforcement learning or an AI player:** rejected, because it costs far more, gives different results from run to run, and finds superhuman routes, which is the opposite of what we need to know. The physics is small and deterministic, so plain search over a few macro-actions plus Monte Carlo noise is enough.

## Consequences

- The Human Model's numbers start as estimates. A one-player voice accuracy test is to replace the voice error with a measured one; until then a Piece that is Fair on paper may still feel hard.
- The thresholds start at: Opening 90% Fair and no Teeth; Easy 80% / 50%; Medium 60% / 70%; Hard 40% / 80%. They are expected to be tuned once the first report is in.
