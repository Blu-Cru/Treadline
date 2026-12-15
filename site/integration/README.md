# Putting Blu Pathing on blucruftc.org

Blu Pathing's website and visualizer are plain static files. There is no build step, and every
link inside them is relative, so they work from any folder or domain. This folder has what you
need to add them to the team's existing React site (Create React App on Vercel).

| File | What it is |
|---|---|
| `BluPathingProjectCard.jsx` | A ready-to-paste React card for the outreach or projects page. No dependencies beyond React. |
| `redirect-index.html` | A one-line landing file so `/blupathing/` opens the project site. |

The two folders have to stay next to each other, because the site links to the visualizer as
`../visualizer/index.html`:

```
blupathing/
  site/          <- this project's site/ folder
  visualizer/    <- this project's visualizer/ folder
```

## Option A: host it inside the React site (blucruftc.org/blupathing/)

Create React App copies everything in `public/` to the build output unchanged, so static pages
placed there are served as they are.

1. In the React site's repository, create `public/blupathing/`.
2. Copy this project's `site/` folder to `public/blupathing/site/`.
3. Copy this project's `visualizer/` folder to `public/blupathing/visualizer/`.
4. Copy `site/integration/redirect-index.html` to `public/blupathing/index.html`.
   (You can delete `public/blupathing/site/integration/` afterwards; the live site doesn't use it.)
5. Copy `BluPathingProjectCard.jsx` into the React source, for example
   `src/components/BluPathingProjectCard.jsx`, and use it on the outreach or projects page:

   ```jsx
   import BluPathingProjectCard from '../components/BluPathingProjectCard';

   export default function Outreach() {
     return (
       <main>
         {/* ...the rest of the page... */}
         <BluPathingProjectCard />
       </main>
     );
   }
   ```

6. Run `npm start` and open `http://localhost:3000/blupathing/`. Check that the docs, the
   "How it works" demos and the visualizer all load.
7. Commit and push. Vercel deploys it with the rest of the site.

From a terminal, steps 1 to 4 look like this (adjust the two paths):

```sh
SRC=~/Documents/GitHub/Blu Pathing
DEST=~/Documents/GitHub/blucru-website/public/blupathing

mkdir -p "$DEST"
cp -R "$SRC/site" "$DEST/site"
cp -R "$SRC/visualizer" "$DEST/visualizer"
cp "$SRC/site/integration/redirect-index.html" "$DEST/index.html"
```

To update later, delete `public/blupathing/site` and `public/blupathing/visualizer` and copy
them again.

### Things to check

- **Use plain links to it.** Blu Pathing is not a React route. Link to it with `<a href="/blupathing/">`,
  not react-router's `<Link>`, so the browser does a full page load. The card already does this.
- **Single-page-app rewrites.** If `vercel.json` rewrites every URL to `/index.html` for React
  Router, that's fine: Vercel serves real files first, and the Blu Pathing pages are real files.
  If a Blu Pathing page ever shows the React site's "not found" page, the file is missing from
  `public/blupathing/`.
- **Service worker.** If the React site registers a service worker that caches the app shell,
  make sure it doesn't answer `/blupathing/` requests with the React app.
- **The card's links** default to `/blupathing/...`. If you host it somewhere else, pass the
  props: `siteHref`, `visualizerHref`, `explainerHref`, `githubHref`.

## Option B: its own Vercel project on a subdomain

This keeps the React site untouched and lets Blu Pathing deploy straight from its own repository.

1. In Vercel, choose **Add New > Project** and import the Blu Pathing GitHub repository.
2. Framework preset: **Other**. Leave the build command empty. Leave the output directory
   empty, so the repository root is served and both `/site/` and `/visualizer/` are available.
3. Add a `vercel.json` at the repository root so the bare domain opens the site:

   ```json
   {
     "redirects": [
       { "source": "/", "destination": "/site/index.html", "permanent": false }
     ]
   }
   ```

4. Deploy, then in **Settings > Domains** add a subdomain such as `blupathing.blucruftc.org`
   and create the DNS record Vercel asks for at your domain provider.
5. On the React site, use the card with full URLs:

   ```jsx
   <BluPathingProjectCard
     siteHref="https://blupathing.blucruftc.org/site/index.html"
     visualizerHref="https://blupathing.blucruftc.org/visualizer/index.html"
     explainerHref="https://blupathing.blucruftc.org/site/docs/how-it-works.html"
   />
   ```

Any other static host works the same way (GitHub Pages, Netlify, a USB stick): keep `site/` and
`visualizer/` side by side.

## Fonts

The site loads Inter and Orbitron from Google Fonts, the same as blucruftc.org, and falls back
to system fonts when offline. The card uses whatever the React site has already loaded.

## Renaming

The name appears as the literal word `Blu Pathing` in the pages, so a find and replace across
`site/` renames it. Code samples use the neutral package `org.blucruftc.pathing`, which doesn't
change.
