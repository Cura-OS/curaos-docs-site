import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const ROOT = join(import.meta.dir, "..");

function sh(script: string, args: string[] = []) {
  return spawnSync("bash", [join(ROOT, script), ...args], { cwd: ROOT, encoding: "utf8" });
}

describe("scripts/lib.sh - flag + content-dir resolution", () => {
  test("parse_flag reads --name VALUE and --name=VALUE", () => {
    const r = spawnSync(
      "bash",
      ["-c", `source "${join(ROOT, "scripts/lib.sh")}"; parse_flag out --foo bar --out hello --baz qux; echo; parse_flag out --out=world`],
      { encoding: "utf8" },
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("hello");
    expect(r.stdout).toContain("world");
  });

  test("resolve_content_dir falls back to the in-repo fixture when none supplied", () => {
    const r = spawnSync(
      "bash",
      ["-c", `source "${join(ROOT, "scripts/lib.sh")}"; resolve_content_dir ""`],
      { cwd: ROOT, encoding: "utf8" },
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("examples/content");
  });

  test("resolve_content_dir dies on a missing supplied dir", () => {
    const r = spawnSync(
      "bash",
      ["-c", `source "${join(ROOT, "scripts/lib.sh")}"; resolve_content_dir /no/such/dir`],
      { cwd: ROOT, encoding: "utf8" },
    );
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("content dir not found");
  });
});

describe("scripts/pin-guard.sh - supply-chain pins", () => {
  test("passes on the committed tree (actions SHA-pinned, image digest-pinned, python ==)", () => {
    const r = sh("scripts/pin-guard.sh");
    expect(r.stdout + r.stderr).toContain("pin-guard: PASS");
    expect(r.status).toBe(0);
  });

  for (const prefix of ["      - uses: ", "      - name: Checkout\n        uses: "]) {
    test(`validates action pins for ${JSON.stringify(prefix)}`, () => {
      const fixture = mkdtempSync(join(tmpdir(), "pin-guard-"));
      try {
        mkdirSync(join(fixture, "scripts"));
        mkdirSync(join(fixture, ".github/workflows"), { recursive: true });
        const script = join(fixture, "scripts/pin-guard.sh");
        writeFileSync(script, readFileSync(join(ROOT, "scripts/pin-guard.sh"), "utf8"));
        const workflow = join(fixture, ".github/workflows/ci.yml");
        const check = (ref: string) => {
          writeFileSync(workflow, `jobs:\n  ci:\n    steps:\n${prefix}${ref}\n`);
          return spawnSync("bash", [script], { cwd: fixture, encoding: "utf8" });
        };
        const pinned = check(`actions/checkout@${"a".repeat(40)}`);
        expect(pinned.status).toBe(0);
        expect(pinned.stdout).toContain("pin-guard: PASS");
        const floating = check("actions/checkout@v4");
        expect(floating.status).toBe(1);
        expect(floating.stderr).toContain("Action not SHA-pinned");
      } finally {
        rmSync(fixture, { recursive: true, force: true });
      }
    });
  }
});

describe("hosting - air-gap invariants", () => {
  test("nginx Dockerfile base image is digest-pinned", () => {
    const df = readFileSync(join(ROOT, "hosting/nginx/Dockerfile"), "utf8");
    expect(df).toMatch(/FROM nginx:[^@]+@sha256:[0-9a-f]{64}/);
  });

  test("the Pages workflow publishes on a merge to main or by hand only (no pr/schedule trigger)", () => {
    const wf = readFileSync(join(ROOT, ".github/workflows/pages.yml"), "utf8");
    expect(wf).toMatch(/^on:\n  push:\n    branches: \[main\]\n  workflow_dispatch:\n\n/m);
    expect(wf.match(/^\s*push:/gm)).toHaveLength(1);
    expect(wf).not.toMatch(/^\s*pull_request:/m);
    expect(wf).not.toMatch(/^\s*schedule:/m);
  });

  test("all GitHub Actions are SHA-pinned", () => {
    const wf = readFileSync(join(ROOT, ".github/workflows/pages.yml"), "utf8");
    const uses = [...wf.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]!);
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) {
      expect(u).toMatch(/@[0-9a-f]{40}$/);
    }
  });
});

describe("scripts/build-all.sh - --api-out is honored without --api-entry", () => {
  // Regression for the path-mismatch bug: the else branch (no --api-entry) used
  // to hardcode the API stage dir, ignoring --api-out, while the external build
  // was pointed at --api-out → the builder couldn't find the API docs. Both the
  // build-api-docs --out and the build-external --api-dir must resolve to the
  // SAME caller-supplied --api-out.
  function runWithStubs(extraArgs: string[]) {
    const work = mkdtempSync(join(tmpdir(), "build-all-"));
    const scripts = join(work, "scripts");
    mkdirSync(scripts, { recursive: true });
    // Real lib.sh (REPO_ROOT resolves to the temp tree) + real entrypoint.
    writeFileSync(join(scripts, "lib.sh"), readFileSync(join(ROOT, "scripts/lib.sh"), "utf8"));
    writeFileSync(join(scripts, "build-all.sh"), readFileSync(join(ROOT, "scripts/build-all.sh"), "utf8"));
    // Stubs record the flags they were invoked with, then exit 0.
    const log = join(work, "calls.log");
    const stub = (name: string) =>
      `#!/usr/bin/env bash\nprintf '${name} %s\\n' "$*" >> "${log}"\nexit 0\n`;
    for (const s of ["build-api-docs.sh", "build-external.sh", "build-techdocs.sh"]) {
      writeFileSync(join(scripts, s), stub(s), { mode: 0o755 });
    }
    // build-all also runs the reference generator (bun public-api-docs.ts) between
    // the api-docs and external steps; stub it so this orchestration test stays
    // about --api-out routing. Real generation is covered by public-api-docs.test.ts.
    writeFileSync(join(scripts, "public-api-docs.ts"), "process.exit(0);\n");
    const r = spawnSync("bash", [join(scripts, "build-all.sh"), ...extraArgs], {
      cwd: work,
      encoding: "utf8",
    });
    const calls = existsSync(log) ? readFileSync(log, "utf8") : "";
    rmSync(work, { recursive: true, force: true });
    return { r, calls };
  }

  test("else branch passes --out=<api-out> to build-api-docs and --api-dir=<api-out> to build-external", () => {
    const { r, calls } = runWithStubs(["--api-out", "/tmp/custom-api-out"]);
    expect(r.status).toBe(0);
    // build-api-docs must be told to WRITE to the custom dir (the bug wrote to the stage dir).
    expect(calls).toMatch(/build-api-docs\.sh .*--out \/tmp\/custom-api-out/);
    // build-external must be told to READ from the SAME custom dir.
    expect(calls).toMatch(/build-external\.sh .*--api-dir \/tmp\/custom-api-out/);
    // No --entry: this exercises the else branch specifically.
    expect(calls).not.toMatch(/build-api-docs\.sh .*--entry/);
  });

  test("default (no --api-out) routes both sides to the in-repo stage dir", () => {
    const { r, calls } = runWithStubs([]);
    expect(r.status).toBe(0);
    expect(calls).toMatch(/build-api-docs\.sh .*--out \S*\.build-workspace\/api/);
    expect(calls).toMatch(/build-external\.sh .*--api-dir \S*\.build-workspace\/api/);
  });
});

describe("scripts/build-api-docs.sh - TypeDoc Markdown emit (in-repo fixture)", () => {
  test("emits a Markdown index for the fixture package", () => {
    // Requires `bun install` to have populated node_modules/.bin/typedoc.
    if (!existsSync(join(ROOT, "node_modules/.bin/typedoc"))) {
      console.log("SKIP: typedoc not installed (run bun install)");
      return;
    }
    const out = mkdtempSync(join(tmpdir(), "api-docs-"));
    try {
      const r = sh("scripts/build-api-docs.sh", ["--out", out]);
      expect(r.stdout + r.stderr).toContain("build-api-docs: PASS");
      expect(existsSync(join(out, "index.md"))).toBe(true);
      const idx = readFileSync(join(out, "index.md"), "utf8");
      expect(idx).toMatch(/isAirGapSafe|DeploymentProfile|DocsHostingOptions/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

describe("scripts/offline-smoke.sh - rejects remote-CDN output", () => {
  test("fails when index.html references a remote CDN asset", () => {
    const site = mkdtempSync(join(tmpdir(), "site-"));
    try {
      mkdirSync(join(site, "assets"), { recursive: true });
      mkdirSync(join(site, "search"), { recursive: true });
      writeFileSync(join(site, "search/search_index.json"), JSON.stringify({ docs: [{ location: "", title: "x", text: "y" }] }));
      writeFileSync(
        join(site, "index.html"),
        `<head><script src="https://cdn.example.com/x.js"></script></head>`,
      );
      const r = sh("scripts/offline-smoke.sh", ["--site", site]);
      expect(r.status).not.toBe(0);
      expect(r.stdout + r.stderr).toMatch(/remote CDN asset references/);
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  });

  test("a canonical address passes, every loaded foreign file fails", () => {
    const site = mkdtempSync(join(tmpdir(), "site-canonical-"));
    const smoke = (head: string) => {
      writeFileSync(join(site, "index.html"), `<head>${head}</head>`);
      return sh("scripts/offline-smoke.sh", ["--site", site]).status;
    };
    const canonical = '<link rel="canonical" href="https://docs.example.com/"><link rel="alternate" href="https://docs.example.com/ar/" hreflang="ar">';
    try {
      mkdirSync(join(site, "assets"), { recursive: true });
      mkdirSync(join(site, "search"), { recursive: true });
      writeFileSync(join(site, "search/search_index.json"), JSON.stringify({ docs: [{ location: "", title: "x", text: "y" }] }));
      expect(smoke(canonical)).toBe(0);
      for (const loaded of [
        '<link rel="stylesheet" href="https://cdn.example.com/x.css">',
        '<link href="https://cdn.example.com/x.css" rel="stylesheet">',
        '<link rel="preconnect" href="https://fonts.example.com">',
        '<link rel="icon" href="//cdn.example.com/x.png">',
        '<script src="//cdn.example.com/x.js"></script>',
      ]) {
        expect(smoke(canonical + loaded), loaded).not.toBe(0);
      }
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  });

  test("passes on a self-contained site with a non-empty search index", () => {
    const site = mkdtempSync(join(tmpdir(), "site-ok-"));
    try {
      mkdirSync(join(site, "assets"), { recursive: true });
      mkdirSync(join(site, "search"), { recursive: true });
      writeFileSync(join(site, "search/search_index.json"), JSON.stringify({ docs: [{ location: "", title: "Home", text: "CuraOS" }] }));
      writeFileSync(join(site, "index.html"), `<head><link rel="stylesheet" href="assets/main.css"></head><body>CuraOS</body>`);
      const r = sh("scripts/offline-smoke.sh", ["--site", site]);
      expect(r.stdout + r.stderr).toContain("offline-smoke: PASS");
      expect(r.status).toBe(0);
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  });
});

describe("scripts/build-techdocs.sh --check - capability preflight (ci.sh step 9 skip contract)", () => {
  // ci.sh gates step 9 on this preflight so it skips-with-notice (like steps 6/7)
  // instead of invoking a build that can only die when the mkdocs/techdocs-core
  // toolchain is absent. The preflight must decide WITHOUT synthesizing a build.
  test("exits 0 (capable) when mkdocs is on PATH, and builds nothing", () => {
    const bin = mkdtempSync(join(tmpdir(), "fakebin-"));
    writeFileSync(join(bin, "mkdocs"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const stage = join(ROOT, ".build-workspace", "techdocs");
    const before = existsSync(stage);
    try {
      const r = spawnSync("bash", [join(ROOT, "scripts/build-techdocs.sh"), "--check"], {
        cwd: ROOT,
        encoding: "utf8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      });
      expect(r.status).toBe(0);
      // --check must short-circuit before any workspace synthesis.
      if (!before) expect(existsSync(stage)).toBe(false);
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  });

  test("exits non-zero (incapable) when neither mkdocs nor techdocs-core is available", () => {
    if (spawnSync("bash", ["-c", "command -v mkdocs"]).status === 0) {
      console.log("SKIP: host has mkdocs; cannot exercise the incapable branch");
      return;
    }
    const r = spawnSync("bash", [join(ROOT, "scripts/build-techdocs.sh"), "--check"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(r.status).not.toBe(0);
    // It refuses via exit code, not a loud die/build attempt.
    expect(r.stdout).not.toContain("build-techdocs: PASS");
  });
});
