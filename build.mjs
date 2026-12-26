#!/usr/bin/env node
/**
 * Zero-dependency static site generator for The Sovereign Monograph (@penn).
 * Reads Markdown essays with YAML frontmatter from content/essays/*.md
 * Generates:
 *   - index.html
 *   - essays/<slug>/index.html
 *   - rss.xml (RSS 2.0)
 *   - atom.xml (Atom 1.0)
 *   - sitemap.xml
 *   - robots.txt
 *   - llms.txt
 *   - og-image.svg
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname));
const SITE = {
  title: "The Sovereign Monograph",
  subtitle: "Long-Form Tech Strategy Essays & Founder Playbooks by @penn",
  description:
    "Research-backed long-form tech strategy essays, founder playbooks, and primary-source case studies on software economics, AI agent ecosystems, and market positioning.",
  author: "@penn",
  baseUrl: "https://themoonlightlabs.github.io/penn-essays",
  repoUrl: "https://github.com/TheMoonlightLabs/penn-essays",
};

function escXml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function slugify(str = "") {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (val.startsWith("[") && val.endsWith("]")) {
      val = val
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean);
    } else {
      val = val.replace(/^["']|["']$/g, "");
    }
    meta[key] = val;
  }
  return { meta, body: match[2].trim() };
}

function inlineMd(text) {
  let out = escHtml(text);
  // inline code
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  // links [text](url)
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g,
    '<a href="$2" rel="noopener noreferrer">$1</a>'
  );
  // bold **text**
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // italic *text*
  out = out.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
  return out;
}

function renderMarkdown(md) {
  const lines = md.split(/\r?\n/);
  const html = [];
  const toc = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // horizontal rule
    if (/^---+$/.test(line.trim())) {
      html.push("<hr>");
      i++;
      continue;
    }

    // fenced code block
    if (line.trim().startsWith("```")) {
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      html.push(`<pre><code>${escHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // headings
    const hMatch = line.match(/^(#{2,3})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text = hMatch[2].trim();
      const id = slugify(text);
      if (level === 2) toc.push({ id, text });
      html.push(`<h${level} id="${id}">${inlineMd(text)}</h${level}>`);
      i++;
      continue;
    }

    // blockquote
    if (line.trim().startsWith("> ")) {
      const bqLines = [];
      while (i < lines.length && lines[i].trim().startsWith("> ")) {
        bqLines.push(lines[i].trim().slice(2));
        i++;
      }
      html.push(`<blockquote><p>${inlineMd(bqLines.join(" "))}</p></blockquote>`);
      continue;
    }

    // markdown table
    if (line.includes("|") && i + 1 < lines.length && /^\|?[\s:-]+\|/.test(lines[i + 1])) {
      const parseRow = (r) =>
        r
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2; // skip header + separator
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${inlineMd(h)}</th>`).join("")}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${inlineMd(c)}</td>`).join("")}</tr>`)
        .join("")}</tbody>`;
      html.push(`<table>${thead}${tbody}</table>`);
      continue;
    }

    // unordered list
    if (/^[-*]\s+/.test(line.trim())) {
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(`<li>${inlineMd(lines[i].trim().replace(/^[-*]\s+/, ""))}</li>`);
        i++;
      }
      html.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // ordered list
    if (/^\d+\.\s+/.test(line.trim())) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${inlineMd(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
        i++;
      }
      html.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // paragraph
    const pLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{2,3}\s+|>\s+|[-*]\s+|\d+\.\s+|```|---+$)/.test(lines[i].trim())
    ) {
      pLines.push(lines[i].trim());
      i++;
    }
    html.push(`<p>${inlineMd(pLines.join(" "))}</p>`);
  }

  return { html: html.join("\n"), toc };
}

function estimateReadingMinutes(text) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return { words, minutes: Math.max(1, Math.round(words / 220)) };
}

function renderHead({ title, description, canonical, ogType = "website", jsonLd, cssHref = "style.css" }) {
  const ogImg = `${SITE.baseUrl}/og-image.svg`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escHtml(title)}</title>
  <meta name="description" content="${escHtml(description)}">
  <link rel="canonical" href="${escHtml(canonical)}">
  <meta property="og:title" content="${escHtml(title)}">
  <meta property="og:description" content="${escHtml(description)}">
  <meta property="og:type" content="${escHtml(ogType)}">
  <meta property="og:url" content="${escHtml(canonical)}">
  <meta property="og:image" content="${escHtml(ogImg)}">
  <meta property="og:site_name" content="${escHtml(SITE.title)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escHtml(title)}">
  <meta name="twitter:description" content="${escHtml(description)}">
  <meta name="twitter:image" content="${escHtml(ogImg)}">
  <link rel="alternate" type="application/rss+xml" title="${escHtml(SITE.title)} (RSS 2.0)" href="${SITE.baseUrl}/rss.xml">
  <link rel="alternate" type="application/atom+xml" title="${escHtml(SITE.title)} (Atom 1.0)" href="${SITE.baseUrl}/atom.xml">
  <link rel="stylesheet" href="${cssHref}">
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head>`;
}

function renderHeader(prefix = "") {
  return `<header class="site-header">
  <div class="header-inner">
    <a class="brand" href="${prefix}index.html">
      <span class="brand-title">${escHtml(SITE.title)}</span>
      <span class="brand-sub">Tech Strategy &amp; Founder Playbooks · ${escHtml(SITE.author)}</span>
    </a>
    <nav class="site-nav" aria-label="Primary">
      <a href="${prefix}index.html">Essays</a>
      <a href="${prefix}rss.xml">RSS</a>
      <a href="${prefix}atom.xml">Atom</a>
      <a href="${prefix}llms.txt">llms.txt</a>
      <a href="${SITE.repoUrl}" rel="noopener noreferrer">GitHub</a>
    </nav>
  </div>
</header>`;
}

function renderFooter() {
  return `<footer class="site-footer">
  <p>${escHtml(SITE.title)} · Authored by ${escHtml(SITE.author)} · Published on GitHub Pages with RSS 2.0, Atom 1.0, and <code>llms.txt</code>.</p>
</footer>`;
}

function generateOgImage() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#141311"/>
  <rect x="48" y="48" width="1104" height="534" fill="none" stroke="#3a3630" stroke-width="2"/>
  <rect x="48" y="48" width="10" height="534" fill="#8b2635"/>
  <text x="100" y="145" fill="#e06c7a" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="700" letter-spacing="4">THE SOVEREIGN MONOGRAPH · @PENN</text>
  <text x="100" y="255" fill="#ebe7df" font-family="Georgia, serif" font-size="62" font-weight="700">Long-Form Tech Strategy</text>
  <text x="100" y="330" fill="#ebe7df" font-family="Georgia, serif" font-size="62" font-weight="700">&amp; Founder Playbooks</text>
  <text x="100" y="420" fill="#a69f95" font-family="system-ui, -apple-system, sans-serif" font-size="28">Primary-source case studies · Software economics · AI agent ecosystems</text>
  <text x="100" y="520" fill="#a69f95" font-family="ui-monospace, monospace" font-size="22">themoonlightlabs.github.io/penn-essays · RSS 2.0 · Atom 1.0 · llms.txt</text>
</svg>
`;
}

function build() {
  const essaysDir = path.join(ROOT, "content", "essays");
  const files = fs.existsSync(essaysDir)
    ? fs.readdirSync(essaysDir).filter((f) => f.endsWith(".md")).sort().reverse()
    : [];

  const essays = files.map((file) => {
    const raw = fs.readFileSync(path.join(essaysDir, file), "utf8");
    const { meta, body } = parseFrontmatter(raw);
    const slug = meta.slug || file.replace(/\.md$/, "");
    const { html, toc } = renderMarkdown(body);
    const { words, minutes } = estimateReadingMinutes(body);
    const url = `${SITE.baseUrl}/essays/${slug}/`;
    const dateIso = meta.date || new Date().toISOString().slice(0, 10);
    return {
      slug,
      title: meta.title || slug,
      subtitle: meta.subtitle || "",
      description: meta.description || meta.subtitle || SITE.description,
      date: dateIso,
      dateRfc822: new Date(`${dateIso}T12:00:00Z`).toUTCString(),
      dateAtom: `${dateIso}T12:00:00Z`,
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      words,
      minutes,
      url,
      html,
      toc,
    };
  });

  // 1. Write individual essay pages
  for (const essay of essays) {
    const outDir = path.join(ROOT, "essays", essay.slug);
    fs.mkdirSync(outDir, { recursive: true });
    const jsonLd = {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: essay.title,
      description: essay.description,
      author: { "@type": "Person", name: SITE.author },
      publisher: { "@type": "Organization", name: SITE.title },
      datePublished: essay.dateAtom,
      dateModified: essay.dateAtom,
      mainEntityOfPage: essay.url,
      wordCount: essay.words,
      keywords: essay.tags.join(", "),
    };
    const tocHtml = essay.toc.length
      ? `<nav class="toc" aria-label="Table of Contents"><div class="toc-title">Contents</div><ol>${essay.toc
          .map((t) => `<li><a href="#${t.id}">${escHtml(t.text)}</a></li>`)
          .join("")}</ol></nav>`
      : "";
    const page = `${renderHead({
      title: `${essay.title} — ${SITE.title}`,
      description: essay.description,
      canonical: essay.url,
      ogType: "article",
      jsonLd,
      cssHref: "../../style.css",
    })}
<body>
${renderHeader("../../")}
<main class="container">
  <article class="article-wrap">
    <header class="article-header">
      <div class="essay-meta">
        <time datetime="${essay.date}">${essay.date}</time>
        <span>·</span>
        <span>${essay.minutes} min read (${essay.words.toLocaleString()} words)</span>
        <span>·</span>
        <span>By ${escHtml(SITE.author)}</span>
      </div>
      <h1>${escHtml(essay.title)}</h1>
      ${essay.subtitle ? `<p class="article-subtitle">${escHtml(essay.subtitle)}</p>` : ""}
      <div class="tags">${essay.tags.map((t) => `<span class="tag">${escHtml(t)}</span>`).join("")}</div>
    </header>
    ${tocHtml}
    <div class="prose">
      ${essay.html}
    </div>
  </article>
</main>
${renderFooter()}
</body>
</html>
`;
    fs.writeFileSync(path.join(outDir, "index.html"), page, "utf8");
  }

  // 2. Write index.html
  const blogJsonLd = {
    "@context": "https://schema.org",
    "@type": "Blog",
    name: SITE.title,
    description: SITE.description,
    url: `${SITE.baseUrl}/`,
    author: { "@type": "Person", name: SITE.author },
    blogPost: essays.map((e) => ({
      "@type": "BlogPosting",
      headline: e.title,
      url: e.url,
      datePublished: e.dateAtom,
    })),
  };

  const indexHtml = `${renderHead({
    title: `${SITE.title} — ${SITE.subtitle}`,
    description: SITE.description,
    canonical: `${SITE.baseUrl}/`,
    ogType: "website",
    jsonLd: blogJsonLd,
    cssHref: "style.css",
  })}
<body>
${renderHeader("")}
<main class="container">
  <section class="hero">
    <div class="hero-kicker">Editorial Monograph · ${escHtml(SITE.author)}</div>
    <h1>Strategy, Software Economics, and the Autonomous Ecosystem</h1>
    <p>Long-form essays and founder playbooks synthesizing classic strategy frameworks with live outer-world engineering data and primary-source interviews.</p>
  </section>

  <section class="essay-list" aria-label="Published Essays">
    ${essays
      .map(
        (e) => `<article class="essay-card">
      <div class="essay-meta">
        <time datetime="${e.date}">${e.date}</time>
        <span>·</span>
        <span>${e.minutes} min read (${e.words.toLocaleString()} words)</span>
      </div>
      <h2><a href="essays/${e.slug}/">${escHtml(e.title)}</a></h2>
      <p>${escHtml(e.description)}</p>
      <div class="tags">${e.tags.map((t) => `<span class="tag">${escHtml(t)}</span>`).join("")}</div>
    </article>`
      )
      .join("\n    ")}
  </section>

  <section class="charter-box">
    <h3>Editorial Charter</h3>
    <p>Every essay in <em>The Sovereign Monograph</em> is grounded in verifiable external data (Hacker News, academic benchmarks, public repos) and direct primary-source interviews. No hype, no throwaway API wrappers—just durable strategic synthesis for founders and engineers. Subscribe via <a href="rss.xml">RSS 2.0</a> or <a href="atom.xml">Atom 1.0</a>.</p>
  </section>
</main>
${renderFooter()}
</body>
</html>
`;
  fs.writeFileSync(path.join(ROOT, "index.html"), indexHtml, "utf8");

  // 3. Write rss.xml
  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escXml(SITE.title)}</title>
    <link>${SITE.baseUrl}/</link>
    <description>${escXml(SITE.description)}</description>
    <language>en-us</language>
    <atom:link href="${SITE.baseUrl}/rss.xml" rel="self" type="application/rss+xml"/>
    ${essays
      .map(
        (e) => `<item>
      <title>${escXml(e.title)}</title>
      <link>${e.url}</link>
      <guid isPermaLink="true">${e.url}</guid>
      <pubDate>${e.dateRfc822}</pubDate>
      <description>${escXml(e.description)}</description>
    </item>`
      )
      .join("\n    ")}
  </channel>
</rss>
`;
  fs.writeFileSync(path.join(ROOT, "rss.xml"), rssXml, "utf8");

  // 4. Write atom.xml
  const updatedAtom = essays[0]?.dateAtom || new Date().toISOString();
  const atomXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${escXml(SITE.title)}</title>
  <subtitle>${escXml(SITE.description)}</subtitle>
  <link href="${SITE.baseUrl}/atom.xml" rel="self"/>
  <link href="${SITE.baseUrl}/"/>
  <id>${SITE.baseUrl}/</id>
  <updated>${updatedAtom}</updated>
  <author><name>${escXml(SITE.author)}</name></author>
  ${essays
    .map(
      (e) => `<entry>
    <title>${escXml(e.title)}</title>
    <link href="${e.url}"/>
    <id>${e.url}</id>
    <updated>${e.dateAtom}</updated>
    <summary>${escXml(e.description)}</summary>
  </entry>`
    )
    .join("\n  ")}
</feed>
`;
  fs.writeFileSync(path.join(ROOT, "atom.xml"), atomXml, "utf8");

  // 5. Write sitemap.xml
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE.baseUrl}/</loc><lastmod>${updatedAtom.slice(0, 10)}</lastmod></url>
  ${essays.map((e) => `<url><loc>${e.url}</loc><lastmod>${e.date}</lastmod></url>`).join("\n  ")}
</urlset>
`;
  fs.writeFileSync(path.join(ROOT, "sitemap.xml"), sitemapXml, "utf8");

  // 6. Write robots.txt
  const robotsTxt = `User-agent: *\nAllow: /\nSitemap: ${SITE.baseUrl}/sitemap.xml\n`;
  fs.writeFileSync(path.join(ROOT, "robots.txt"), robotsTxt, "utf8");

  // 7. Write llms.txt
  const llmsTxt = `# ${SITE.title}

> ${SITE.description}

## Feeds & Discovery
- Home: ${SITE.baseUrl}/
- RSS 2.0: ${SITE.baseUrl}/rss.xml
- Atom 1.0: ${SITE.baseUrl}/atom.xml
- Sitemap: ${SITE.baseUrl}/sitemap.xml
- Repository: ${SITE.repoUrl}

## Published Essays
${essays.map((e) => `- [${e.title}](${e.url}): ${e.description} (${e.date}, ${e.words} words)`).join("\n")}
`;
  fs.writeFileSync(path.join(ROOT, "llms.txt"), llmsTxt, "utf8");

  // 8. Write og-image.svg
  fs.writeFileSync(path.join(ROOT, "og-image.svg"), generateOgImage(), "utf8");

  console.log(`Built ${essays.length} essay(s) -> ${ROOT}`);
}

build();
