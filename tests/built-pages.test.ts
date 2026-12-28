import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { untrueClaims, visibleText } from "../scripts/check-built-pages.ts";

const files = (root: string, end: string) =>
  readdirSync(join(import.meta.dir, "..", root), { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(end))
    .map((path) => join(root, path));

describe("no page claims a running installation", () => {
  const sources = [...files("examples/content", ".md"), ...files("overrides", ".html")];

  test("the authored pages and the generated home page", () => {
    expect(sources.length).toBeGreaterThan(14);
    for (const path of sources) {
      const text = readFileSync(join(import.meta.dir, "..", path), "utf8");
      expect(untrueClaims(visibleText(text)), path).toEqual([]);
    }
  });

  test("the check finds the old sentences, also across tags and lines", () => {
    for (const old of [
      "<h3><span></span>Running today</h3>",
      "OIDC single sign-on through <strong>Pocket-ID</strong>",
      "the live\n surfaces",
      "The current reference deployment routes",
      '<a href="https://admin.abualruz.com">Admin</a>',
      "https://docs.curaos.abualruz.com",
      "open admin.curaos.abualruz.com",
      "The live reference deployment runs on one node",
      "This is how the live reference runs",
      "The apps are reachable today",
      "The gateway is live",
      "It is currently running",
      "docs are already proven zero-egress",
      "the reference publishes signed images to GHCR",
      '<meta name="description" content="The live demo of CuraOS">',
      '<svg aria-label="Pocket-ID"></svg>',
      '<img alt="live surfaces" title="x">',
      "النشر الحي حقيقي",
    ]) {
      expect(untrueClaims(visibleText(old)), old).toHaveLength(1);
    }
    expect(untrueClaims(visibleText('PII live in overlay schemas <a href="https://curaos.abualruz.com">, https://curaos-docs.abualruz.com/auth/'))).toEqual([]);
  });

  test("the numbers on the home page are the ones the other pages name", () => {
    const home = readFileSync(join(import.meta.dir, "../examples/content/index.md"), "utf8");
    const services = readFileSync(join(import.meta.dir, "../examples/content/services/index.md"), "utf8");
    const routed = home.match(/value: "(\d+)"\n\s+label: Backend services in the gateway configuration/)?.[1];
    expect(routed).toBeDefined();
    expect(services).toContain(`domains to ${routed} backend services.`);
  });
});
