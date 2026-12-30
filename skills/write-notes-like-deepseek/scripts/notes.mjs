#!/usr/bin/env node
/**
 * Zero-dependency pure ESM entry point for write-notes-like-deepseek.
 * Run from the host project root. Compatible with Node.js >=18.
 *
 * Usage: node <skill-dir>/scripts/notes.mjs <list|search|verify|archive> [args...]
 */
import { runArchive } from "./lib/archive.mjs";
import { runList, runSearch } from "./lib/query.mjs";
import { resolveNoteRoot } from "./lib/tree.mjs";
import { runVerify } from "./lib/verify.mjs";

const USAGE = `Usage:
  node <skill-dir>/scripts/notes.mjs list [--all] [--lifecycle <name>] [--class <name>] [--json]
  node <skill-dir>/scripts/notes.mjs search <term1> [term2...] [--include-archived] [--lifecycle <name>] [--class <name>] [--json]
  node <skill-dir>/scripts/notes.mjs verify [--write]
  node <skill-dir>/scripts/notes.mjs verify-tree | verify-format | verify-archived [--write]
  node <skill-dir>/scripts/notes.mjs archive <note> [--superseded-by <new-note>]

Run from the host project root. Set AGENT_NOTE_ROOT to override .agents/notes.
Requires Node.js >=18; zero external dependencies.`;

const ALIASES = {
  "verify-notes": "verify",
  "verify-agent-note-tree": "verify-tree",
  "verify-agent-note-format": "verify-format",
  "verify-archived-agent-notes": "verify-archived",
  "archive-agent-note": "archive",
};

function parseVerifyFlags(args, allowWrite) {
  let write = false;
  for (const arg of args) {
    if (allowWrite && arg === "--write") {
      write = true;
    } else {
      return { error: `notes.mjs: unknown flag "${arg}"` };
    }
  }
  return { write };
}

const [requested, ...args] = process.argv.slice(2);
if (!requested || requested === "--help" || requested === "-h" || requested === "help") {
  console.log(USAGE);
  process.exit(requested ? 0 : 1);
}

const command = ALIASES[requested] ?? requested;
const noteRoot = resolveNoteRoot();

let exitCode = 0;
switch (command) {
  case "list":
    exitCode = runList(noteRoot, args);
    break;
  case "search":
    exitCode = runSearch(noteRoot, args);
    break;
  case "verify": {
    const parsed = parseVerifyFlags(args, true);
    if (parsed.error) {
      console.error(parsed.error);
      exitCode = 2;
      break;
    }
    exitCode = runVerify(noteRoot, { mode: "all", write: parsed.write });
    break;
  }
  case "verify-tree": {
    const parsed = parseVerifyFlags(args, false);
    if (parsed.error) {
      console.error(parsed.error);
      exitCode = 2;
      break;
    }
    exitCode = runVerify(noteRoot, { mode: "tree" });
    break;
  }
  case "verify-format": {
    const parsed = parseVerifyFlags(args, false);
    if (parsed.error) {
      console.error(parsed.error);
      exitCode = 2;
      break;
    }
    exitCode = runVerify(noteRoot, { mode: "format" });
    break;
  }
  case "verify-archived": {
    const parsed = parseVerifyFlags(args, true);
    if (parsed.error) {
      console.error(parsed.error);
      exitCode = 2;
      break;
    }
    exitCode = runVerify(noteRoot, { mode: "archived", write: parsed.write });
    break;
  }
  case "archive":
    exitCode = runArchive(noteRoot, args);
    break;
  default:
    console.error(`notes.mjs: unknown command "${requested}"\n`);
    console.log(USAGE);
    exitCode = 2;
    break;
}

process.exit(exitCode);
