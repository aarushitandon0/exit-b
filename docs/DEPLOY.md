# Deploying Exit B

Exit B is a static Vite site. `vercel.json` sets the framework (`vite`), build command
(`npm run build`), output directory (`dist`), an SPA rewrite of non-file routes to
`/index.html`, long-cache headers for hashed `/assets/*`, and `no-cache` for `index.html`.

**One environment variable is needed for AI reading: `FIREWORKS_API_KEY`.** The reader is
ON (`MAPREAD.liveAI = true` in `src/game/constants.js`) and READ WITH AI sends the
straightened photo to the Fireworks API, where Nexus Auto (model id `auto`) chooses a model
to read it. Add `FIREWORKS_API_KEY` in the Vercel dashboard under
Project → Settings → Environment Variables for **Preview** and **Production** (never a
`VITE_` name; it must stay server-side). Optionally add `MAP_MODEL` to override the default
`auto`; make sure `MAP_READER_DISABLED` is not set to `1` and `MAP_READER_MOCK` is unset or
`0`. Redeploy after changing variables.

Without the key the status check answers `NO_KEY`, the AI option is not offered (no AI
button, no notice) and the site behaves exactly like the on-device flow. The `api/read-map.js`
function is deployed automatically by Vercel and never logs or echoes the key.

The reader's Fireworks access ends on **22 December 2026** (`MAPREAD.liveUntil`,
`2026-12-23T00:00:00+05:30`). The server checks its own clock, so from that moment it
answers `ENDED` and never calls Fireworks — no redeploy is needed. To turn the AI reader off
sooner, set `MAPREAD.liveAI: false` or `MAP_READER_DISABLED=1`.

All commands below are for **Windows with Git Bash**, run from the project folder:

```bash
cd /c/Users/Aarushi/Downloads/exit-b
```

## Option A — Vercel CLI

```bash
npx vercel login
npx vercel
npx vercel --prod
```

What to answer:

| Prompt | Answer |
| --- | --- |
| `Log in to Vercel` | pick your method (browser / email) and finish in the browser |
| `Set up and deploy "…/exit-b"?` | `y` |
| `Which scope should contain your project?` | your own account |
| `Link to existing project?` | `n` |
| `What's your project's name?` | `exit-b` |
| `In which directory is your code located?` | `./` (press Enter) |
| `Want to modify these settings?` | `n` — Vercel reads `vercel.json` (Vite, `npm run build`, `dist`) |

`npx vercel` makes a preview deployment; `npx vercel --prod` publishes the production URL.
Prompt wording can differ slightly between CLI versions — accept the defaults above.

## Option B — GitHub + Vercel dashboard

1. Create an empty repository on GitHub (no README, no .gitignore, no licence).
2. Push this repo (Git Bash):

   ```bash
   git remote add origin https://github.com/<your-username>/exit-b.git
   git push -u origin main
   ```

3. In the Vercel dashboard: **Add New… → Project → Import** the `exit-b` repository.
4. Framework preset: **Vite** (auto-detected). Build command `npm run build`, output
   directory `dist`. Do **not** add environment variables. Click **Deploy**.

## After deploy checklist

- [ ] Open the live URL — the landing hero loads (3D attract scene, "SCROLL TO BEGIN").
- [ ] Hard refresh a deep route (e.g. `https://<your-domain>/about` and `/game`) — the app
      loads instead of a 404, no console errors, no failed requests.
- [ ] Run one drill: pick a sample building → skip the briefing → escape to the assembly point.
- [ ] Open DevTools → Console: 0 errors and no failed requests. Opening the upload screen
      calls `GET /api/read-map` (status only — no Fireworks call); no request goes to
      `api.fireworks.ai` until READ WITH AI is clicked. With `FIREWORKS_API_KEY` set,
      upload a plan photo, press READ WITH AI and check the editor shows
      "READ THROUGH NEXUS AUTO · \<name\>. CHECK THE EXITS BEFORE YOU PLAY."
- [ ] Check the link preview: in `index.html`, replace the canonical / `og:url` placeholders
      (`https://your-domain.example/`) with the live URL and change `og:image` /
      `twitter:image` to the absolute `https://<your-domain>/og-image.png`, then redeploy
      (`npx vercel --prod` or push to `main`). Verify with a card validator or by pasting
      the URL in a chat that unfurls links.
- [ ] On GitHub: make the repository **public** (Settings → General → Danger Zone →
      Change visibility) and confirm `LICENSE` (MIT) shows on the repo page.
