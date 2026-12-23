# Chess Game Auditor

A website that reads your chess games, checks every move with Stockfish and shows where each game turned.
Everything runs in your own browser: there is no account, and your games are not sent to a server of ours.

This is the first phase of the project. Pattern detection across games comes in later phases.

## What it does

- Downloads public games by Chess.com username, for the months you choose
- Reads PGN files from Lichess, Chess.com or your own records
- Filters games by player, date, game type, colour and result
- Analyses games with Stockfish and saves the results, so no game is analysed twice
- Reports on each game: winning-chance chart, accuracy, blunders, mistakes, inaccuracies, turning points and better lines

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm ci
npm run dev
```

Then open the address it prints.

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests |
| `npm run build` | Type check, then build the website into `dist/` |
| `npm run test:e2e` | Build, then test the site in Chromium with the real engine. Needs Playwright: `npm i --no-save playwright && npx playwright install chromium` |

The contents of `dist/` work on any static web host, including GitHub Pages.

## Reading a report

Stockfish's evaluation is turned into a winning chance from 0 to 100%. The verdict on a move depends on how many points it gives away:

| Verdict | Points lost |
| --- | --- |
| Inaccuracy `?!` | 5 or more |
| Mistake `?` | 10 or more |
| Blunder `??` | 15 or more |

Errors in a game that is already decided therefore count for less. The thresholds are in `src/lib/assess.ts`. Accuracy is the average over all moves, so it will differ from the figures on Chess.com and Lichess.

More time per position gives more reliable verdicts. The default is 0.5 seconds, about 40 seconds for a 40-move game.

## Known limits

- Chess.com can refuse requests when it receives too many. The site asks for one month at a time, retries twice, then stops and keeps what it has. Uploading a PGN file always works.
- Chess960 and other variants are skipped.
- Games live in one browser. Clearing its site data deletes them.

## How the code is organised

| Path | Purpose |
| --- | --- |
| `src/lib/pgn.ts` | Splitting, reading and replaying PGN |
| `src/lib/chesscom.ts`, `import.ts` | Chess.com downloads and importing |
| `src/lib/engine.ts`, `queue.ts` | Talking to Stockfish, and the analysis queue |
| `src/lib/assess.ts` | Winning chances, verdicts and accuracy |
| `src/lib/db.ts` | Storage in the browser (IndexedDB) |
| `src/components/` | The pages |

## Licence

[GPL 3](LICENSE), because the site includes [Stockfish.js](https://github.com/nmrugg/stockfish.js).
