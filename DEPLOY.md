# Deploying ndrewchen.com

The site is static files: the home page (`index.html`, `pfp.webp`, `favicon.svg`, `preview.png`, `robots.txt`)
and the `writing/` and `running/` folders.
GitHub Pages serves them at https://ndrewchen.com from the `main` branch of this repo.

## Making a change

Edit, commit, and push to `main`. The **Deploy site** workflow publishes the new version in about a minute.
Only those files and the `writing/` and `running/` folders are published; everything else in the repo stays private to the repo.

## Adding a post

1. Copy `writing/stories-i-want-to-earn/` to `writing/<new-slug>/` and replace the title, date, description,
   canonical and `og:` URLs, and the text in its `index.html`.
2. Add the post to the top of the list in `writing/index.html` (newest first).
3. Push to `main`. It's live at `https://ndrewchen.com/writing/<new-slug>/` in about a minute.

## Running tools (`running/`)

`running/index.html` lists the tools; add each new tool there, in its own folder, sharing `running/style.css`.

The VDOT calculator is `running/vdot/`: `index.html` is the page, `vdot.js` the running math, `links.js` the
share-link format, `app.js` the page's behavior.
The math follows the official VDOT O2 calculator; `npm test` checks it against outputs captured from that
calculator (`tests/fixtures/vdoto2.json`), and `tests/links.test.js` checks that every kind of run survives a
share link. Run the tests after any change to `vdot.js` or `links.js`. When you use a new source, add it to the
calculator's Sources list. Saved runs live in each visitor's browser (localStorage), never on a server. Share
links carry the selected runs in the URL's #fragment, which browsers don't send to the server either.

## Undoing a change

- Revert the commit (`git revert <commit>`) and push. The previous version is live again in about a minute.
- Or, in the repo's **Actions** tab, open an earlier **Deploy site** run and choose **Re-run all jobs**.

## Recovering

There is no database and no visitor data. Everything is in this repo, on GitHub and in your local clone.
A full restore is: push `main` (or re-run the latest **Deploy site** run).

## Monitoring

The **Uptime check** workflow loads the site once a day and checks that the page and photo come back.
If it fails, GitHub emails you. GitHub pauses scheduled workflows in public repos after 60 days with no
commits; if you get a notice about that, re-enable it from the Actions tab.

## Visitor stats

GoatCounter counts page views, referrers and countries without cookies:
https://ndrewchen.goatcounter.com. The script is the last thing in each page's `<body>`; copy it into
new posts. Visits from `localhost` aren't counted, and ad blockers hide some real visits, so the numbers
run a little low.

## Cost

$0 for hosting: GitHub Pages is free for public repos, and no billing account is attached, so there is
nothing to overspend. The only cost is the domain renewal at Squarespace Domains (next due 2027-09-06).

## DNS (managed in Squarespace Domains)

| Host | Type | Value |
|---|---|---|
| `@` | ALIAS | `ndrewchen.github.io` |
| `www` | CNAME | `ndrewchen.github.io` |

The ALIAS record makes Squarespace hand out GitHub Pages' current IPv4 and IPv6 addresses, so it stays
correct if GitHub ever changes them. These two records replaced the Squarespace parking records. The
`_domainconnect` record is Squarespace's one-click setup helper; leave it.

If you ever move DNS to a provider without ALIAS support, use these instead of the ALIAS record:
A records `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
(optionally AAAA `2606:50c0:8000::153` through `2606:50c0:8003::153`).

## Who can see what

- The site is public and open to search engines. `robots.txt` asks AI training crawlers to stay out;
  well-behaved ones honor it, others may not.
- The repo is public, because GitHub Pages on a free account requires it. It contains only the site and
  these deploy files: no secrets, keys, or personal data beyond what the site itself shows.
- This repo is named after your username, so GitHub treats it as your profile repo. Adding a `README.md`
  would show it on github.com/ndrewchen; this file is named `DEPLOY.md` to avoid that.
- Outside services the pages load from: Google Fonts (the typefaces), cdnjs (the WebGL library for
  the tree) and GoatCounter (visitor stats). All three see visitors' IP addresses.

## Change log

Gaps closed while preparing the deploy:

- Made `index.html` a complete standalone page (doctype, language, viewport, charset, base margins),
  instead of relying on the claude.ai viewer to supply them.
- Added search and link-preview tags with real `https://ndrewchen.com/` URLs, a canonical link, and
  light/dark browser theme colors. Removed the staging file `head-tags.html`.
- Added `robots.txt`: search engines allowed, AI training crawlers asked to stay out.
- Added the **Deploy site** workflow: publishes only the site files, one deploy at a time.
- Added the **Uptime check** workflow: daily check, emails on failure.
- Added `.gitignore` for macOS `.DS_Store` files. Exploration pages stay out of the repo via
  `.git/info/exclude` on this machine.
- Added the `writing/` section (a post list and the first post), a Writing link on the home page, and
  the `writing/` folder to the **Deploy site** workflow.
- Added GoatCounter visitor stats to every page.
- Added the running tools page at `running/` with the VDOT calculator at `running/vdot/`, its tests in `tests/`, and `running/` to the **Deploy site** workflow.

## Tradeoffs

This setup optimizes for **low effort and zero cost**: no new accounts, no keys to manage, and every
change deploys by pushing to `main`.

- For a **private repo**, move hosting to Firebase Hosting or Cloudflare Pages (free), or upgrade to
  GitHub Pro (paid). Drawback: a new account or a deploy key to manage.
- For **no outside requests**, copy the font and the WebGL library into this repo. Drawback: about
  100 KB more to download and occasional manual updates.
- For **stronger domain protection**, verify `ndrewchen.com` in GitHub's Pages settings. This stops
  anyone else from attaching the domain to their own GitHub site.
