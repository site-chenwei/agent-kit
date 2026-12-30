/**
 * Zero-dependency `list` and `search` commands tailored for coding agents.
 * Excludes `archived/` by default so active authority stays prominent.
 */
import { readFileSync } from "node:fs";
import { extractTitle, normalizeText } from "./markdown.mjs";
import {
  ARCHIVE_DIR,
  CLASSES,
  LIFECYCLES,
  walkActiveNotes,
  walkArchivedNotes,
} from "./tree.mjs";

const ALL_LIFECYCLES = [...LIFECYCLES, ARCHIVE_DIR];

function collectNotes(noteRoot, { includeArchived, lifecycleFilter, classFilter }) {
  const active = walkActiveNotes(noteRoot).notes;
  const archived =
    includeArchived || lifecycleFilter === ARCHIVE_DIR
      ? walkArchivedNotes(noteRoot).notes
      : [];
  const all = [...active, ...archived];
  return all.filter((note) => {
    if (lifecycleFilter && note.lifecycle !== lifecycleFilter) return false;
    if (classFilter && note.cls !== classFilter) return false;
    return true;
  });
}

function parseListArgs(args) {
  let all = false;
  let json = false;
  let lifecycleFilter = null;
  let classFilter = null;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--all") {
      all = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--lifecycle") {
      const value = args[++i];
      if (!value) return { error: "Error: --lifecycle requires a value" };
      if (!ALL_LIFECYCLES.includes(value)) {
        return {
          error: `Error: invalid lifecycle "${value}" (allowed: ${ALL_LIFECYCLES.join(", ")})`,
        };
      }
      lifecycleFilter = value;
    } else if (arg === "--class") {
      const value = args[++i];
      if (!value) return { error: "Error: --class requires a value" };
      if (!CLASSES.includes(value)) {
        return {
          error: `Error: invalid class "${value}" (allowed: ${CLASSES.join(", ")})`,
        };
      }
      classFilter = value;
    } else {
      return { error: `Error: unknown argument "${arg}"` };
    }
  }

  return { all, json, lifecycleFilter, classFilter };
}

export function runList(noteRoot, args) {
  const opts = parseListArgs(args);
  if (opts.error) {
    console.error(opts.error);
    return 2;
  }

  const notes = collectNotes(noteRoot, {
    includeArchived: opts.all,
    lifecycleFilter: opts.lifecycleFilter,
    classFilter: opts.classFilter,
  });

  const rows = notes.map((note) => {
    const raw = readFileSync(note.fullPath, "utf8");
    const title = extractTitle(raw) || note.filename;
    return {
      rel: note.rel,
      lifecycle: note.lifecycle,
      class: note.cls,
      date: note.date,
      title,
    };
  });

  if (opts.json) {
    console.log(JSON.stringify(rows, null, 2));
    return 0;
  }

  if (rows.length === 0) {
    console.log("(no notes found)");
    return 0;
  }

  for (const row of rows) {
    console.log(`${row.rel} | ${row.title}`);
  }
  return 0;
}

function parseSearchArgs(args) {
  let includeArchived = false;
  let json = false;
  let lifecycleFilter = null;
  let classFilter = null;
  const terms = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--include-archived") {
      includeArchived = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--lifecycle") {
      const value = args[++i];
      if (!value) return { error: "Error: --lifecycle requires a value" };
      if (!ALL_LIFECYCLES.includes(value)) {
        return {
          error: `Error: invalid lifecycle "${value}" (allowed: ${ALL_LIFECYCLES.join(", ")})`,
        };
      }
      lifecycleFilter = value;
    } else if (arg === "--class") {
      const value = args[++i];
      if (!value) return { error: "Error: --class requires a value" };
      if (!CLASSES.includes(value)) {
        return {
          error: `Error: invalid class "${value}" (allowed: ${CLASSES.join(", ")})`,
        };
      }
      classFilter = value;
    } else if (arg.startsWith("-")) {
      return { error: `Error: unknown flag "${arg}"` };
    } else {
      terms.push(arg);
    }
  }

  if (terms.length === 0) {
    return {
      error:
        "Usage: node <skill-dir>/scripts/notes.mjs search <term1> [term2...] [--include-archived] [--lifecycle <name>] [--class <name>] [--json]",
    };
  }

  return { includeArchived, json, lifecycleFilter, classFilter, terms };
}

export function runSearch(noteRoot, args) {
  const opts = parseSearchArgs(args);
  if (opts.error) {
    console.error(opts.error);
    return 2;
  }

  const lowerTerms = opts.terms.map((t) => t.toLowerCase());
  const notes = collectNotes(noteRoot, {
    includeArchived: opts.includeArchived,
    lifecycleFilter: opts.lifecycleFilter,
    classFilter: opts.classFilter,
  });

  const results = [];
  for (const note of notes) {
    const raw = normalizeText(readFileSync(note.fullPath, "utf8"));
    const haystack = `${note.rel}\n${raw}`.toLowerCase();
    if (!lowerTerms.every((term) => haystack.includes(term))) continue;

    const title = extractTitle(raw) || note.filename;
    const lines = raw.split("\n");
    const allMatches = [];
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed) continue;
      const lowerLine = trimmed.toLowerCase();
      if (lowerTerms.some((term) => lowerLine.includes(term))) {
        allMatches.push({
          line: i + 1,
          text: trimmed.length > 160 ? `${trimmed.slice(0, 157)}...` : trimmed,
        });
      }
    }

    results.push({
      rel: note.rel,
      title,
      matches: allMatches.slice(0, 5),
      extraCount: Math.max(0, allMatches.length - 5),
    });
  }

  if (opts.json) {
    console.log(
      JSON.stringify(
        results.map(({ rel, title, matches }) => ({ rel, title, matches })),
        null,
        2,
      ),
    );
    return 0;
  }

  if (results.length === 0) {
    console.log("(no matches)");
    return 0;
  }

  for (const item of results) {
    console.log(`${item.rel} | ${item.title}`);
    for (const match of item.matches) {
      console.log(`  L${match.line}: ${match.text}`);
    }
    if (item.extraCount > 0) {
      console.log(`  (+${item.extraCount} more)`);
    }
  }
  return 0;
}
