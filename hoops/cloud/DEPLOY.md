# Brier Stats cloud job: auto-final when every device is off (0.40.0)

The app makes a quiet, decided game final by itself, but only while some device has Brier Stats open. This job runs in
the club's Firebase project (`moundbook-ghs`) every 5 minutes and does the same thing when every device is off. It uses
the app's rules:

- The game must be in its last period (the 4th, a jamboree's 2nd half, or an overtime) with a team ahead. A tied game
  never goes final.
- With no board, the game goes final after 17 quiet minutes. The app's 15, plus 2 so an open device always gets there
  first.
- If the gym board ran out at 0:00 with a team ahead, or the scorer ended the period, the game goes final 5 minutes on.
- It leaves the game alone if the board's clock is running, if the scoring iPad's heartbeat is under 2 minutes old, or
  if anyone touched the game.
- It writes a plain Final: the book, the fan page copy, the season list row and the score bug. It also pokes VOTC Live
  so lock screens show Final.
- Once an hour it lists tonight's and last night's stuck games in `hoopsPublic/_stuck`. Those are games still "pre"
  3 hours after tip-off, or live and quiet 2 hours without being decided. It never changes them.

No Firestore rules change: the job runs with the project's own server access.

## Deploy it (once, from a Mac)

You need Node.js. In Terminal, `node -v` should print v20 or later. If it doesn't, install the LTS from
https://nodejs.org first.

1. Unzip `brier-cloud.zip` into Downloads, so you have a `brier-cloud` folder.
2. Paste this into Terminal:

       cd ~/Downloads/brier-cloud/functions && npm install && cd .. && npx -y firebase-tools@latest login && npx -y firebase-tools@latest deploy --only functions --project moundbook-ghs

   - `login` opens a browser. Sign in with the Google account that owns the moundbook-ghs Firebase project.
   - On the first deploy it may ask to turn on some Google Cloud services (Cloud Functions, Cloud Build, Artifact
     Registry, Cloud Scheduler). Say yes. The project is already on the Blaze plan.
   - If it asks how many days to keep container images, answer 1.
3. It's done when it prints `Deploy complete!`. In the Firebase console, Functions lists `brierAutoFinal`, running
   every 5 minutes.

Cost: it should stay in the free tier. Cloud Scheduler gives 3 free jobs a month. A run with no live game reads one
document. A run that finishes a game does a handful of reads and writes.

## Change it or turn it off

- Change it: edit `functions/autofinal.js` and run the same deploy line again.
- Turn it off: `npx -y firebase-tools@latest functions:delete brierAutoFinal --region us-central1 --project moundbook-ghs`
- See what it did: Firebase console › Functions › brierAutoFinal › Logs. It logs only runs that finished a game or
  changed the stuck list.

## Tests (project files, app-tests)

- `test_cloud_autofinal.js`: the job's rules against the Firestore emulator.
- `test_cloud_wake.js`: the real app scores a game, goes dark, and the job finishes it. The iPad then wakes and keeps
  the Final, and Reopen still works.
