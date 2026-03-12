# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

`agents-init` is a single-file Bash CLI tool (`agents-init.sh`) that bootstraps AI agent configuration for repositories. It uses `.agents/` as the single source of truth and creates the appropriate symlinks/wrappers for each supported agent (Claude Code, Cursor).

## Running

```bash
./agents-init.sh              # init all agents + generate AGENTS.md
./agents-init.sh check        # verify symlinks and structure
./agents-init.sh --claude     # init only Claude Code
./agents-init.sh --cursor     # init only Cursor
./agents-init.sh --force      # overwrite existing non-symlink files
./agents-init.sh --no-generate # skip AGENTS.md generation
```

## Architecture

The script has two commands (`init` and `check`) and is structured as:

1. **Symlink primitives** — `ensure_symlink` handles all symlink creation with skip/replace/backup/create logic.
2. **Project detection** — `detect_*` functions auto-detect project name (from package.json/Cargo.toml/dirname), tech stack, scripts, structure, and conventions to generate `AGENTS.md`.
3. **Agent setups** — Each agent has its own `setup_<agent>` function:
   - **Claude**: Symlinks `CLAUDE.md → AGENTS.md`, `.claude/rules → ../.agents/rules`, `.claude/skills → ../.agents/skills`
   - **Cursor**: Generates `.mdc` wrapper files in `.cursor/rules/` that reference `.agents/rules/*.md` via `@[file](mdc:...)` syntax
4. **Check system** — `check_symlink`, `check_file_exists`, `check_dir_exists`, and `check_cursor_rules` verify the repo matches expected state.

## Key Design Decisions

- `.agents/rules/` and `.agents/skills/` are the canonical locations; agent-specific config directories contain only symlinks or generated wrappers.
- `--force` backs up existing files to `.bak` before replacing; without it, non-symlink conflicts are skipped with a warning.
- Cursor `.mdc` wrappers use `alwaysApply: true` and reference source files via Cursor's `mdc:` protocol.
- The `check` command auto-detects which agents are configured (skips missing links) unless specific `--agent` flags are passed.
