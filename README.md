# Gym Tracker

An offline workout log for iPhone. The app's code is public; your training data stays on your phone.

## Put it online (once)

1. Get these files onto the `main` branch.
2. On GitHub: **Settings → Pages → Source: Deploy from a branch → `main`, `/ (root)` → Save**.
3. After a minute or two the app is at `https://furkannemirr.github.io/gym-tracker/`.

## Install on iPhone

Open that address in Safari, tap **Share → Add to Home Screen**, and always use the app from its icon.
Safari and the installed app store data separately. Deleting the app deletes its data, so export backups.

## Files

| File | Job |
|---|---|
| `index.html`, `styles.css` | Page skeleton and look |
| `app.js` | Screens and buttons |
| `logic.js` | Exercises, default days, calculations, backup checks |
| `db.js` | Saving on the phone |
| `timer.js`, `chart.js` | Rest timer, progress chart |
| `sw.js` | Offline copy. **Raise `VERSION` whenever an app file changes** |
| `test/` | `node --test` for calculations; `node test/e2e.cjs` for a browser walkthrough (needs Playwright) |
