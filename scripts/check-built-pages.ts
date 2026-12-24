// check-built-pages.ts <site dir>: reads every finished page as a visitor sees it and fails on a claim that is not true
// while CuraOS has no running public installation. build-external.sh runs it, so such a page is never published.
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const CLAIMS =
  /Pocket-?ID|running today|shipped today|right now|live (?:surfaces?|demo|deployment|now)|current reference deployment|https?:\/\/(?!curaos(?:-docs)?\.)[a-z0-9-]+\.abualruz\.com|الواجهات الحية|النشر الحي/gi;

export const visibleText = (html: string) =>
  html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<a\b[^>]*\bhref="([^"]*)"[^>]*>/gi, " $1 ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

export const untrueClaims = (text: string) => [...text.matchAll(CLAIMS)].map((match) => match[0]);

if (import.meta.main) {
  const root = process.argv[2];
  if (!root) throw new Error("usage: check-built-pages.ts <site dir>");
  const pages = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".html"));
  if (pages.length === 0) throw new Error(`no pages in ${root}`);
  const found = pages.flatMap((page) =>
    untrueClaims(visibleText(readFileSync(join(root, page), "utf8"))).map((claim) => `${relative(".", join(root, page))}: ${claim}`),
  );
  if (found.length > 0) {
    console.error(found.join("\n"));
    process.exit(1);
  }
  console.log(`  ${pages.length} finished pages, no claim of a running installation`);
}
