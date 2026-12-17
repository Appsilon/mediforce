# `@mediforce/website`

The Mediforce documentation site: a Docusaurus build of the engineering and
workflow-authoring docs, themed to look like the product.

```bash
pnpm --filter @mediforce/website start    # dev server, hot reload
pnpm --filter @mediforce/website build    # production build into website/build
pnpm --filter @mediforce/website serve    # serve the built site
```

## What you must not do to it

**Do not move `docs/` at the repository root into here without moving its
guards.** That folder also serves **mediforce.ai** from GitHub Pages — the
`.html` files, `nav.js`, `CNAME`, `setup/`, `case-studies/`,
`features/` and `images/` back live URLs, and so does every `.md` in it, which
Jekyll renders (`docs/README.md` is live at `mediforce.ai/README`).
`scripts/check_doc_links.py` fails the build on a doc unreachable from the
routing table in `docs/README.md`, so the routing table and that checker move
with the content or the build breaks.

**The version pill is derived, not typed.** The navbar pill reads `version` from
the **repository root** [`package.json`](../package.json) — the platform's own
version, not this site's, which is why `website/package.json` carries no
`version` field to bump. It states which Mediforce the docs describe. Bump it at
the root; never write the number into a page or the config.

**Single-version docs on purpose.** One Mediforce is registered per deployment
(ADR-0013), so there is no older release to browse and no versioned-docs
directory to maintain.

## Where it is served

`mediforce.ai/docs` — a path on the marketing site, not a `docs.` subdomain. A
repository gets one GitHub Pages site and mediforce.ai already holds it, so
[`.github/workflows/pages.yml`](../.github/workflows/pages.yml) composes both
into one artifact: Jekyll builds the root `docs/` folder to the site root, this
build is copied in at `/docs`, and the pair deploy together. That is what
`baseUrl: '/docs/'` in the config is for — change one without the other and
every asset path 404s.

Two consequences worth knowing. A broken build here blocks a marketing-site
deploy, because they publish as one artifact. And on a pull request that
workflow builds the site without deploying it — the only place either the build
or `typecheck` runs in CI, since the root `tsc -b` has no `website` reference
and `docusaurus build` transpiles without checking types (which is what
`tsconfig.json` says at the top of the file, and why the workflow runs both).

## The marketing site in `docs/`

The root of mediforce.ai is not this package: it is the hand-written `.html`
in [`docs/`](../docs/), deployed by the same `pages.yml`.

`docs/news.html` merges GitHub releases with the Appsilon blog posts about Mediforce into one timeline. It renders `docs/news.json` and nothing else: both feeds are baked by `pnpm news:build` ([`scripts/build-news.ts`](../scripts/build-news.ts)). The blog has no choice — `www.appsilon.com/post/rss.xml` sends no `Access-Control-Allow-Origin`, so a page on mediforce.ai cannot read it however simple the code. Releases could be read live, since `api.github.com` does send the header, but the rules about which of them are news at all would then exist a second time in inline browser script where no test reaches them. `pages.yml` runs the build daily **and on every published release**, so a release still lands within minutes of being cut.

**A release card carries no description, deliberately.** A release body is a changelog: the two written so far open with a hand-written lede, but an auto-generated one opens with `## What's Changed` and a bullet list, so the first usable line is a commit message — worse on a card than nothing. A release is a compact row of name and date, and only a post carries prose, because only a post's feed has a description field written to be read alone.

Which posts count is `POST_FILTERS` in [`scripts/news/feeds.ts`](../scripts/news/feeds.ts), matched against the title, the description and the URL slug — adding a series is one line there. The feed writes apostrophes three ways (curly in titles, `&#39;` in descriptions, hyphens in slugs), so matching goes through `normalise()`; a straight-quoted needle compared directly finds nothing and fails silently. A post's description is the feed's own field, capped at 220 characters on the way in — 18 of the feed's 100 run past what a card can hold. `news.json` is committed, so an unreachable feed costs freshness rather than the page: the script exits 0 and the previous file stays.

Pages link to each other as `security.html` so any local server finds them, and the deploy drops the extension: [`scripts/clean_site_urls.py`](../scripts/clean_site_urls.py) rewrites the built site's links, canonical URLs, sitemap and `nav.js` to `/security`, which GitHub Pages serves from the same file. Old `.html` links still load, and `nav.js` tidies the address bar when they do.

`sitemap.xml` isn't in `docs/`: [`scripts/build_sitemap.py`](../scripts/build_sitemap.py) writes it during the deploy from every built page with a canonical URL, dated by each page's last commit.

`docs/theme.css` holds the shared palette, copied from the app's `globals.css`,
and every page links it **after** its own `<style>` so it wins the cascade. A
page that needs to opt out of the dotted ground adds a third `<style>` after
that link — see `docs/fda-principles.html`.

`docs/workflow-diagram.js` draws the animated workflow diagram on every case study from the JSON inside its `<figure class="wf-figure">`, and renders the downloadable PNG. Change the workflow there, not in an image. The `workflow-diagram.webp` beside each page is the card picture and the no-script fallback, so it needs updating by hand. Pages load the script with a `?v=` hash, which `pnpm gen:og-cards` checks.

## Theming

`src/css/custom.css` copies the app's tokens from
`packages/platform-ui/src/app/globals.css` and `tailwind.config.ts` — the
primary green, `#fafafa` ground, card white, border, `0.5rem` radius, Inter body
and Space Grotesk headings. The page is the workflow canvas: a dotted ground at
`gap: 24 / size: 1`, the same values as `<Background variant={Dots} />` in
`workflow-diagram.tsx`, with articles and the previous/next cards drawn as white
step nodes floating on it. Change a colour in the app and change it here too, or
the two drift.

## Link checking

`pnpm check:docs` link-checks these pages along with the rest of the repo, and
resolves their targets the way Docusaurus does: an extensionless target such as
`../run/verify` and a bare directory both work here and nowhere else in the
repo. Nothing under `website/docs/` has to declare the `status` / `audience` /
`last_reviewed` frontmatter `docs/` requires, and none of it is walked for
reachability from `docs/README.md` — this sidebar routes a reader here.

Search is `@easyops-cn/docusaurus-search-local`: the index ships inside the
build, so it needs no Algolia account and works on preview deploys.
