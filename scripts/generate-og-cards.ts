/**
 * One Open Graph card per marketing page, rendered from the page's own head.
 *
 * The pages are the source of truth: `<title>`, `<meta name="description">` and
 * `<link rel="canonical">` are read off each `.html` file under `docs/`, so a new
 * page gets a card by existing. A page missing a title or canonical fails the
 * run rather than shipping a blank card.
 *
 * Satori lays the card out and emits text as outline paths, so sharp can
 * rasterise without a font installed on the host. Fonts are committed under
 * `scripts/assets/fonts/` for the same reason: no network in the build.
 */

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import satori from 'satori';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const GTM_CONTAINER = 'GTM-MLDWFWKK';
const FOOTER_LINKS = [
  'Home', 'Data Delivery', 'Collecting Documents', 'Validation', 'Security', 'FDA Alignment',
  'News', 'Self-host', 'GitHub', 'Talk to Our Experts', 'Appsilon.com',
];
const OUT = path.join(DOCS, 'images', 'og');
const FONTS = path.join(ROOT, 'scripts', 'assets', 'fonts');

const WIDTH = 1200;
const HEIGHT = 630;
const CARD_BASE = 'https://mediforce.ai/images/og';
const LLMS = 'llms.txt';
const ROBOTS = 'robots.txt';

/** Written as in `docs/theme.css`, converted here so the two cannot drift. */
const TOKENS = {
  ground: 'hsl(0 0% 98%)',
  dot: 'hsl(214.3 31.8% 88%)',
  accent: 'hsl(161 94% 30%)',
  ink: 'hsl(222.2 84% 4.9%)',
  muted: 'hsl(215.4 16.3% 46.9%)',
};

/** Satori's colour parser does not take space-separated `hsl()`. */
function hslToHex(value: string): string {
  const [h, s, l] = value
    .replace(/hsl\(|\)|%/g, '')
    .split(/[\s,]+/)
    .map(Number);
  const chroma = ((1 - Math.abs((2 * l) / 100 - 1)) * s) / 100;
  const sector = h / 60;
  const x = chroma * (1 - Math.abs((sector % 2) - 1));
  const [r, g, b] = (
    [
      [chroma, x, 0],
      [x, chroma, 0],
      [0, chroma, x],
      [0, x, chroma],
      [x, 0, chroma],
      [chroma, 0, x],
    ] as const
  )[Math.floor(sector) % 6];
  const m = l / 100 - chroma / 2;
  const channel = (c: number) =>
    Math.round((c + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

const C = Object.fromEntries(
  Object.entries(TOKENS).map(([k, v]) => [k, hslToHex(v)]),
) as Record<keyof typeof TOKENS, string>;

interface Page {
  file: string;
  slug: string;
  title: string;
  description: string;
  url: string;
}

async function htmlFiles(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await htmlFiles(full)));
    } else if (entry.name.endsWith('.html')) {
      found.push(full);
    }
  }
  return found;
}

function extract(html: string, pattern: RegExp): string | null {
  const match = html.match(pattern);
  return match ? match[1].trim() : null;
}

function decode(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&middot;/g, '·')
    .replace(/\s+/g, ' ');
}

/** The card already shows the brand, so the title does not repeat it. */
function stripBrand(title: string): string {
  return title
    .replace(/\s*[-–—|·]\s*Mediforce\s*$/i, '')
    .replace(/^\s*Mediforce\s*[-–—|·]\s*/i, '')
    .trim();
}

function displayUrl(url: string): string {
  const { host } = new URL(url);
  const pathname = new URL(url).pathname.replace(/(index)?\.html$/, '');
  return pathname === '/' ? host : host + pathname;
}

function slugFor(url: string): string {
  const pathname = new URL(url).pathname.replace(/^\/|\/$/g, '').replace(/\.html$/, '');
  return pathname === '' ? 'index' : pathname.replace(/\//g, '-');
}

async function collectPages(): Promise<Page[]> {
  const pages: Page[] = [];
  for (const file of (await htmlFiles(DOCS)).sort()) {
    const relative = path.relative(ROOT, file);
    const html = await readFile(file, 'utf-8');

    // A noindex page is not part of the site's surface: it needs no canonical,
    // no card, no sitemap entry and no line in llms.txt.
    if (/<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i.test(html)) {
      console.log(`[og] skip ${relative} (noindex)`);
      continue;
    }

    const title = extract(html, /<title>([\s\S]*?)<\/title>/i);
    const url = extract(html, /<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i);
    const description = extract(html, /<meta[^>]+name="description"[^>]+content="([^"]*)"/i);

    if (title === null) throw new Error(`${relative}: no <title>`);
    if (url === null) throw new Error(`${relative}: no <link rel="canonical">`);

    const slug = slugFor(url);

    // The card is generated and the tags that describe it are hand-written, so
    // the run holds them to each other. Without this, editing a `<title>` and
    // forgetting its `og:title` ships a share preview that contradicts the page.
    const mustMatch: [string, string | null, string][] = [
      ['og:image', extract(html, /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i), `${CARD_BASE}/${slug}.png`],
      ['og:url', extract(html, /<meta[^>]+property="og:url"[^>]+content="([^"]+)"/i), url],
      ['og:title', extract(html, /<meta[^>]+property="og:title"[^>]+content="([^"]*)"/i), title],
      ['twitter:title', extract(html, /<meta[^>]+name="twitter:title"[^>]+content="([^"]*)"/i), title],
    ];
    const topic = title.replace(/\s*\|\s*Mediforce\s*$/, '').trim();
    for (const tag of ['og:image:alt', 'twitter:image:alt'] as const) {
      const attr = tag.startsWith('og:') ? 'property' : 'name';
      mustMatch.push([
        tag,
        extract(html, new RegExp(`<meta[^>]+${attr}="${tag}"[^>]+content="([^"]*)"`, 'i')),
        `${topic} — Mediforce social card`,
      ]);
    }
    if (description !== null) {
      mustMatch.push([
        'og:description',
        extract(html, /<meta[^>]+property="og:description"[^>]+content="([^"]*)"/i),
        description,
      ]);
    }
    for (const [tag, found, want] of mustMatch) {
      if (found === null) throw new Error(`${relative}: no ${tag}`);
      if (found !== want) throw new Error(`${relative}: ${tag} is "${found}", page says "${want}"`);
    }

    pages.push({
      file: relative,
      slug,
      title: stripBrand(decode(title)),
      description: description === null ? '' : decode(description),
      url,
    });
  }
  return pages;
}

function card(page: Page, mark: string, appsilon: string, dots: string) {
  const isHome = page.slug === 'index';

  return {
    type: 'div',
    props: {
      style: {
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '72px',
        backgroundColor: C.ground,
        backgroundImage: `url("${dots}")`,
        backgroundRepeat: 'repeat',
      },
      children: [
        {
          type: 'div',
          props: {
            style: { display: 'flex', alignItems: 'center', gap: '20px' },
            children: [
              { type: 'img', props: { src: mark, height: isHome ? 108 : 64 } },
              {
                type: 'div',
                props: {
                  style: {
                    fontFamily: 'Space Grotesk',
                    fontSize: isHome ? 92 : 54,
                    letterSpacing: '-0.03em',
                    color: C.accent,
                  },
                  children: 'Mediforce',
                },
              },
            ],
          },
        },
        {
          type: 'div',
          props: {
            style: { display: 'flex', flexDirection: 'column', gap: '20px' },
            children: [
              {
                type: 'div',
                props: {
                  style: {
                    fontFamily: 'Space Grotesk',
                    fontSize: isHome ? 46 : 62,
                    lineHeight: 1.15,
                    letterSpacing: '-0.025em',
                    color: C.muted,
                    maxWidth: '95%',
                  },
                  children: page.title,
                },
              },
              page.description
                ? {
                    type: 'div',
                    props: {
                      style: {
                        fontFamily: 'Inter',
                        fontSize: 27,
                        lineHeight: 1.45,
                        color: C.muted,
                        maxWidth: '86%',
                      },
                      children: page.description,
                    },
                  }
                : null,
            ].filter(Boolean),
          },
        },
        {
          type: 'div',
          props: {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            },
            children: [
              {
                type: 'div',
                props: {
                  style: { fontFamily: 'Inter', fontSize: 25, color: C.muted },
                  children: displayUrl(page.url),
                },
              },
              { type: 'img', props: { src: appsilon, height: 30 } },
            ],
          },
        },
      ],
    },
  };
}

async function main() {
  const [grotesk, inter] = await Promise.all([
    readFile(path.join(FONTS, 'SpaceGrotesk-Bold.ttf')),
    readFile(path.join(FONTS, 'Inter-Regular.ttf')),
  ]);

  // Trimmed at build time so the mark tracks docs/logo.png rather than a copy.
  const markPng = await sharp(path.join(DOCS, 'logo.png')).trim().png().toBuffer();
  const mark = `data:image/png;base64,${markPng.toString('base64')}`;

  const appsilonSvg = await readFile(path.join(DOCS, 'images', 'appsilon-logo.svg'));
  const appsilon = `data:image/svg+xml;base64,${appsilonSvg.toString('base64')}`;

  const dotTile =
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24">` +
    `<circle cx="12" cy="12" r="1" fill="${C.dot}"/></svg>`;
  const dots = `data:image/svg+xml;base64,${Buffer.from(dotTile).toString('base64')}`;

  const pages = await collectPages();

  // llms.txt is written by hand on purpose - it is a curated guide, not a dump
  // of titles - but a page missing from it is invisible to the assistants it
  // exists for, and nothing else would notice.
  // A Sitemap: line was silently dropped from robots.txt once already, and with
  // Cloudflare's managed file disabled this is the only thing serving the path.
  // nav.js and theme.css are cached for four hours at the edge, and the pages
  // that depend on them are not. A stale nav.js paired with fresh HTML prepends
  // a second header to every page, which is what shipping without this did.
  const notFound = await readFile(path.join(DOCS, '404.html'), 'utf-8');
  const relative = [...notFound.matchAll(/\b(?:href|src)="(?![a-z]+:|\/\/|#|\/)([^"]*)"/g)].map((m) => m[1]);
  if (relative.length > 0) {
    throw new Error(`docs/404.html is served at any missing path, so its links must start with /. Relative: ${relative.join(', ')}`);
  }

  for (const file of await htmlFiles(DOCS)) {
    const html = await readFile(file, 'utf-8');
    const footer = html.match(/<footer class="footer">([\s\S]*?)<\/footer>/);
    const labels = footer === null ? [] : [...footer[1].matchAll(/<a [^>]*>([^<]+)<\/a>/g)].map((link) => link[1]);
    if (labels.join('|') !== FOOTER_LINKS.join('|')) {
      throw new Error(`${path.relative(ROOT, file)}: footer links are [${labels.join(', ')}], expected [${FOOTER_LINKS.join(', ')}]`);
    }
  }

  for (const file of await htmlFiles(DOCS)) {
    const html = await readFile(file, 'utf-8');
    const loader = html.includes(`'dataLayer','${GTM_CONTAINER}')`);
    const noscript = html.includes(`ns.html?id=${GTM_CONTAINER}`);
    if (loader === false || noscript === false) {
      throw new Error(`${path.relative(ROOT, file)}: missing the ${GTM_CONTAINER} Google Tag Manager snippets`);
    }
  }

  for (const asset of ['nav.js', 'theme.css', 'workflow-diagram.js']) {
    const bytes = await readFile(path.join(DOCS, asset));
    const want = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
    for (const page of pages) {
      const html = await readFile(path.join(ROOT, page.file), 'utf-8');
      if (asset === 'workflow-diagram.js' && html.includes('class="wf-figure"') === false) continue;
      const found = html.match(new RegExp(`${asset.replace('.', '\\.')}\\?v=([0-9a-f]{8})`));
      if (found === null) throw new Error(`${page.file}: ${asset} has no ?v= cache key`);
      if (found[1] !== want) {
        throw new Error(`${page.file}: ${asset}?v=${found[1]} but the file hashes to ${want}`);
      }
    }
  }

  const robots = await readFile(path.join(DOCS, ROBOTS), 'utf-8');
  for (const sitemap of ['/sitemap.xml', '/docs/sitemap.xml']) {
    if (robots.includes(`Sitemap: https://mediforce.ai${sitemap}`) === false) {
      throw new Error(`${ROBOTS} does not point at ${sitemap}`);
    }
  }

  const llms = await readFile(path.join(DOCS, LLMS), 'utf-8');
  const absent = pages.filter((page) => llms.includes(page.url) === false);
  if (absent.length > 0) {
    throw new Error(`${LLMS} does not list: ${absent.map((p) => p.url).join(', ')}`);
  }
  await mkdir(OUT, { recursive: true });

  for (const page of pages) {
    const svg = await satori(card(page, mark, appsilon, dots) as never, {
      width: WIDTH,
      height: HEIGHT,
      fonts: [
        { name: 'Space Grotesk', data: grotesk, weight: 700, style: 'normal' },
        { name: 'Inter', data: inter, weight: 400, style: 'normal' },
      ],
    });

    const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
    await writeFile(path.join(OUT, `${page.slug}.png`), png);

    const kb = Math.round(png.length / 1024);
    console.log(`[og] ${page.slug}.png  ${String(kb).padStart(3)} KB  ${page.file}`);
  }

  console.log(`[og] ${pages.length} cards -> ${path.relative(ROOT, OUT)}`);
}

main().catch((error) => {
  console.error(`[og] ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
