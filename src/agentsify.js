#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

// ─── Colors & Helpers ─────────────────────────────────────────────────────────

const RED = "\x1b[0;31m";
const GREEN = "\x1b[0;32m";
const YELLOW = "\x1b[0;33m";
const BLUE = "\x1b[0;34m";
const BOLD = "\x1b[1m";
const NC = "\x1b[0m";

function die(msg) {
  process.stderr.write(`${RED}error:${NC} ${msg}\n`);
  process.exit(1);
}
function warn(msg) {
  process.stdout.write(`${YELLOW}warn:${NC}  ${msg}\n`);
}
function info(msg) {
  process.stdout.write(`${BLUE}info:${NC}  ${msg}\n`);
}
function ok(msg) {
  process.stdout.write(`${GREEN}ok:${NC}    ${msg}\n`);
}
function header(msg) {
  process.stdout.write(`\n${BOLD}── ${msg} ──${NC}\n`);
}

// ─── Utility ────────────────────────────────────────────────────────────────

function fileExists(p) {
  try {
    fs.statSync(p);
    return true;
  } catch {
    return false;
  }
}

function isSymlink(p) {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function existsOnDisk(p) {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

function globPrefix(dir, prefix) {
  try {
    return fs.readdirSync(dir).filter((f) => f.startsWith(prefix));
  } catch {
    return [];
  }
}

// ─── Defaults ───────────────────────────────────────────────────────────────

let command = "init";
let agents = [];
let force = false;
let noGenerate = false;
let checkErrors = 0;

// ─── Usage ──────────────────────────────────────────────────────────────────

function usage() {
  console.log(`Usage: agentsify [command] [options]

Bootstrap AI agent configuration with .agents/ as the single source of truth.

Commands:
  init            Setup symlinks (default)
  check           Verify repo matches expected format

Options:
  --claude        Only Claude Code
  --cursor        Only Cursor
  --all           All agents (default)
  --no-generate   Skip AGENTS.md generation (init only)
  --force         Overwrite existing files (init only)
  -h, --help      Show this help

Examples:
  agentsify                      # Setup all agents, generate AGENTS.md
  agentsify check                # Verify all symlinks are correct
  agentsify check --claude       # Verify only Claude setup
  agentsify --claude             # Setup only Claude
  agentsify --force              # Overwrite existing non-symlink files`);
  process.exit(0);
}

// ─── Parse args ─────────────────────────────────────────────────────────────

const argv = process.argv.slice(2);
for (const arg of argv) {
  switch (arg) {
    case "init":
      command = "init";
      break;
    case "check":
      command = "check";
      break;
    case "--claude":
      agents.push("claude");
      break;
    case "--cursor":
      agents.push("cursor");
      break;
    case "--all":
      agents = ["claude", "cursor"];
      break;
    case "--no-generate":
      noGenerate = true;
      break;
    case "--force":
      force = true;
      break;
    case "-h":
    case "--help":
      usage();
      break;
    default:
      die(`unknown option: ${arg}`);
  }
}

if (agents.length === 0) {
  agents = ["claude", "cursor"];
}

// ─── Symlink primitives ────────────────────────────────────────────────────

const isWindows = process.platform === "win32";

function symlinkType(target, linkPath) {
  // On Windows, use 'junction' for directories (no admin rights needed),
  // 'file' for file symlinks
  if (!isWindows) return undefined;
  // Resolve target relative to linkPath's parent to check if it's a directory
  const resolved = path.resolve(path.dirname(linkPath), target);
  return isDir(resolved) ? "junction" : "file";
}

function createSymlink(target, linkPath) {
  const type = symlinkType(target, linkPath);
  if (type === "junction") {
    // Junctions require absolute target paths on Windows
    const absTarget = path.resolve(path.dirname(linkPath), target);
    fs.symlinkSync(absTarget, linkPath, "junction");
  } else {
    fs.symlinkSync(target, linkPath, type);
  }
}

function readSymlinkTarget(linkPath) {
  const target = fs.readlinkSync(linkPath);
  if (!isWindows) return target;
  // Junctions store absolute paths — normalize back to relative for comparison
  if (path.isAbsolute(target)) {
    return path.relative(path.dirname(linkPath), target);
  }
  return target;
}

function ensureSymlink(target, linkPath) {
  if (isSymlink(linkPath)) {
    const current = readSymlinkTarget(linkPath);
    if (current === target) {
      ok(`${linkPath} -> ${target} (already correct, skipping)`);
      return;
    }
    info(`${linkPath} -> ${current} (replacing with ${target})`);
    fs.unlinkSync(linkPath);
    createSymlink(target, linkPath);
    ok(`${linkPath} -> ${target}`);
    return;
  }

  if (existsOnDisk(linkPath)) {
    if (force) {
      const bak = `${linkPath}.bak`;
      warn(`${linkPath} exists, backing up to ${bak}`);
      fs.renameSync(linkPath, bak);
      createSymlink(target, linkPath);
      ok(`${linkPath} -> ${target} (forced)`);
    } else {
      warn(
        `${linkPath} exists and is not a symlink (use --force to overwrite)`
      );
    }
    return;
  }

  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  createSymlink(target, linkPath);
  ok(`${linkPath} -> ${target}`);
}

// ─── Project detection ──────────────────────────────────────────────────────

function detectProjectName() {
  if (isFile("package.json")) {
    try {
      const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
      if (pkg.name) return pkg.name;
    } catch {}
  }
  return path.basename(process.cwd());
}

function detectTechStack() {
  const stack = [];

  // Languages & runtimes
  if (isFile("package.json")) stack.push("Node.js");
  if (isFile("tsconfig.json")) stack.push("TypeScript");
  if (isFile("Cargo.toml")) stack.push("Rust");
  if (isFile("go.mod")) stack.push("Go");
  if (isFile("pyproject.toml") || isFile("requirements.txt"))
    stack.push("Python");
  if (
    isFile("pom.xml") ||
    isFile("build.gradle") ||
    isFile("build.gradle.kts")
  )
    stack.push("Java/Kotlin");

  // Frontend frameworks
  if (isFile("package.json")) {
    try {
      const raw = fs.readFileSync("package.json", "utf8");
      if (raw.includes('"react"')) stack.push("React");
      if (raw.includes('"vue"')) stack.push("Vue");
      if (raw.includes('"svelte"')) stack.push("Svelte");
      if (raw.includes('"next"')) stack.push("Next.js");
      if (raw.includes('"vite"')) stack.push("Vite");
    } catch {}
  }

  // Build tools
  if (isFile("Makefile")) stack.push("Make");
  if (isFile("Dockerfile")) stack.push("Docker");

  // Linters / formatters
  if (
    isFile(".prettierrc") ||
    isFile(".prettierrc.json") ||
    isFile(".prettierrc.js") ||
    isFile(".prettierrc.cjs")
  )
    stack.push("Prettier");
  if (
    globPrefix(".", "eslint.config.").length > 0 ||
    globPrefix(".", ".eslintrc").length > 0
  )
    stack.push("ESLint");
  if (isFile("biome.json") || isFile("biome.jsonc")) stack.push("Biome");

  return stack.length === 0 ? "Not detected" : stack.join(", ");
}

function detectScripts() {
  const lines = [];

  if (isFile("package.json")) {
    try {
      const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
      if (pkg.scripts) {
        for (const name of Object.keys(pkg.scripts)) {
          lines.push(`- \`npm run ${name}\``);
        }
      }
    } catch {}
  }

  if (isFile("Makefile")) {
    try {
      const content = fs.readFileSync("Makefile", "utf8");
      const re = /^([a-zA-Z_-]+):/gm;
      let m;
      while ((m = re.exec(content)) !== null) {
        lines.push(`- \`make ${m[1]}\``);
      }
    } catch {}
  }

  return lines.join("\n");
}

function detectStructure() {
  const lines = [];
  try {
    for (const entry of fs.readdirSync(".")) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      if (isDir(entry)) {
        lines.push(`- \`${entry}/\``);
      }
    }
  } catch {}
  return lines.join("\n");
}

function detectConventions() {
  const lines = [];

  if (
    globPrefix(".", "eslint.config.").length > 0 ||
    globPrefix(".", ".eslintrc").length > 0
  )
    lines.push("- ESLint for linting");

  if (
    isFile(".prettierrc") ||
    isFile(".prettierrc.json") ||
    isFile(".prettierrc.js") ||
    isFile(".prettierrc.cjs") ||
    isFile("prettier.config.js") ||
    isFile("prettier.config.cjs")
  )
    lines.push("- Prettier for formatting");

  if (isFile("biome.json") || isFile("biome.jsonc"))
    lines.push("- Biome for linting & formatting");

  if (isFile(".editorconfig")) lines.push("- EditorConfig for editor settings");

  return lines.length === 0
    ? "No specific conventions detected."
    : lines.join("\n");
}

// ─── AGENTS.md generation ────────────────────────────────────────────────────

function generateAgentsMd() {
  if (isFile("AGENTS.md")) {
    info("AGENTS.md already exists, skipping generation");
    return;
  }

  // If CLAUDE.md exists (not a symlink) — migrate its content to AGENTS.md
  if (isFile("CLAUDE.md") && !isSymlink("CLAUDE.md")) {
    const content = fs.readFileSync("CLAUDE.md", "utf8");
    fs.writeFileSync("AGENTS.md", content);
    ok("Migrated CLAUDE.md content to AGENTS.md");
    return;
  }

  const name = detectProjectName();
  const stack = detectTechStack();
  const scripts = detectScripts();
  const structure = detectStructure();
  const conventions = detectConventions();

  const content = `# ${name}

## Project Overview

<!-- Describe your project here -->

## Tech Stack

${stack}

## Development Commands

${scripts}

## Project Structure

${structure}

## Code Conventions

${conventions}
`;

  fs.writeFileSync("AGENTS.md", content);
  ok("Generated AGENTS.md");
}

// ─── .gitignore ─────────────────────────────────────────────────────────────

const GITIGNORE_ENTRIES = [
  "CLAUDE.md",
  ".cursorrules",
  ".claude/rules",
  ".claude/skills",
  ".cursor/rules",
  ".cursor/skills",
];

function setupGitignore() {
  let content = "";
  try {
    content = fs.readFileSync(".gitignore", "utf8");
  } catch {}

  const lines = content.split("\n");
  const missing = GITIGNORE_ENTRIES.filter(
    (entry) => !lines.some((line) => line.trim() === entry)
  );

  if (missing.length === 0) {
    ok(".gitignore already has agent entries");
    return;
  }

  const block = "\n# agentsify (generated symlinks)\n" + missing.join("\n") + "\n";
  fs.writeFileSync(".gitignore", content.trimEnd() + "\n" + block);
  ok(`.gitignore updated (+${missing.length} entries)`);
}

// ─── .agents/ directory setup ───────────────────────────────────────────────

function setupAgentsDir() {
  fs.mkdirSync(".agents/rules", { recursive: true });
  fs.mkdirSync(".agents/skills", { recursive: true });
  ok(".agents/ directory ready");
}

// ─── Agent setups ───────────────────────────────────────────────────────────

function setupClaude() {
  header("Claude Code");
  ensureSymlink("AGENTS.md", "CLAUDE.md");
  fs.mkdirSync(".claude", { recursive: true });
  ensureSymlink("../.agents/rules", ".claude/rules");
  ensureSymlink("../.agents/skills", ".claude/skills");
}

function setupCursor() {
  header("Cursor");
  fs.mkdirSync(".cursor", { recursive: true });
  ensureSymlink("../.agents/rules", ".cursor/rules");
}

// ─── Check primitives ───────────────────────────────────────────────────────

function checkPass(msg) {
  process.stdout.write(`${GREEN}  ✓${NC} ${msg}\n`);
}

function checkFail(msg) {
  process.stdout.write(`${RED}  ✗${NC} ${msg}\n`);
  checkErrors++;
}

function checkDirExists(p) {
  if (isDir(p)) {
    checkPass(`${p}/ exists`);
  } else {
    checkFail(`${p}/ missing`);
  }
}

function checkFileExists(p) {
  if (isFile(p)) {
    checkPass(`${p} exists`);
  } else {
    checkFail(`${p} missing`);
  }
}

function checkSymlink(linkPath, expectedTarget) {
  if (!existsOnDisk(linkPath)) {
    checkFail(`${linkPath} missing`);
    return;
  }

  if (!isSymlink(linkPath)) {
    checkFail(`${linkPath} is not a symlink (regular file/dir)`);
    return;
  }

  const actual = readSymlinkTarget(linkPath);
  if (actual === expectedTarget) {
    checkPass(`${linkPath} -> ${expectedTarget}`);
  } else {
    checkFail(`${linkPath} -> ${actual} (expected ${expectedTarget})`);
  }
}

// ─── Check agents ───────────────────────────────────────────────────────────

const SYMLINKS_FOR_AGENT = {
  claude: [
    ["CLAUDE.md", "AGENTS.md"],
    [".claude/rules", "../.agents/rules"],
    [".claude/skills", "../.agents/skills"],
  ],
  cursor: [
    [".cursor/rules", "../.agents/rules"],
  ],
};

const LABEL_FOR_AGENT = {
  claude: "Claude Code",
  cursor: "Cursor",
};

function runCheck() {
  header("agentsify check");
  info(`Working directory: ${process.cwd()}`);

  header("Base");
  checkFileExists("AGENTS.md");
  if (isDir(".agents/rules")) checkDirExists(".agents/rules");
  if (isDir(".agents/skills")) checkDirExists(".agents/skills");

  const explicit = agents.length !== 2;

  for (const agent of agents) {
    let printedHeader = false;
    const symlinks = SYMLINKS_FOR_AGENT[agent] || [];

    for (const [linkPath, target] of symlinks) {
      if (!explicit && !existsOnDisk(linkPath)) continue;

      if (!printedHeader) {
        header(LABEL_FOR_AGENT[agent]);
        printedHeader = true;
      }

      checkSymlink(linkPath, target);
    }

  }

  console.log();
  if (checkErrors === 0) {
    ok("All checks passed");
  } else {
    die(`${checkErrors} check(s) failed`);
  }
}

// ─── Main ───────────────────────────────────────────────────────────────────

function runInit() {
  header("agentsify");
  info(`Working directory: ${process.cwd()}`);

  setupAgentsDir();
  setupGitignore();

  if (!noGenerate) {
    generateAgentsMd();
  }

  for (const agent of agents) {
    switch (agent) {
      case "claude":
        setupClaude();
        break;
      case "cursor":
        setupCursor();
        break;
    }
  }

  header("Done");
  info("Source of truth: .agents/ + AGENTS.md");
  info("Run 'agentsify --help' for options");
}

switch (command) {
  case "init":
    runInit();
    break;
  case "check":
    runCheck();
    break;
}
