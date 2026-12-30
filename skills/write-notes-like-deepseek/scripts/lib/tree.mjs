/**
 * Shared structural definitions and directory walkers for Agent Notes.
 * Resolves `.agents/notes` from cwd (or `AGENT_NOTE_ROOT`).
 */
import { existsSync, readdirSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";

export const LIFECYCLES = ["proposed", "implemented", "rejected"];
export const ARCHIVE_DIR = "archived";
export const CLASSES = [
  "feature",
  "bug-fix",
  "simplification",
  "architecture",
  "process",
  "testing",
];
export const ROOT_ALLOWLIST = new Set(["AGENTS.md", "CLAUDE.md", "README.md"]);
export const SUBDIR_ALLOWLIST = new Set(["AGENTS.md", "CLAUDE.md"]);
export const FILENAME_RE = /^\d{4}-\d{2}-\d{2}-.+\.md$/;

export function toPosix(p) {
  return p.replace(/\\/g, "/");
}

export function resolveNoteRoot(cwd = process.cwd(), env = process.env) {
  return env.AGENT_NOTE_ROOT
    ? resolve(cwd, env.AGENT_NOTE_ROOT)
    : resolve(cwd, ".agents/notes");
}

function listMd(dir, prefix = "") {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...listMd(resolve(dir, entry.name), rel));
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      out.push(rel);
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

export function walkActiveNotes(noteRoot) {
  const notes = [];
  const errors = [];
  if (!existsSync(noteRoot)) {
    return { exists: false, notes, errors };
  }

  for (const entry of readdirSync(noteRoot, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    if (entry.name === "INDEX.md") {
      errors.push(
        "structure: INDEX.md — centralized index is forbidden; use `notes.mjs list` or `notes.mjs search`",
      );
      continue;
    }
    if (entry.isFile() && entry.name.endsWith(".md") && !ROOT_ALLOWLIST.has(entry.name)) {
      errors.push(
        `structure: ${entry.name} — stray markdown file at notes root; move into {lifecycle}/{class}/yyyy-mm-dd-topic.md`,
      );
      continue;
    }
    if (
      entry.isDirectory() &&
      entry.name !== ARCHIVE_DIR &&
      !LIFECYCLES.includes(entry.name)
    ) {
      errors.push(
        `structure: ${entry.name}/ — unknown lifecycle folder (allowed: ${LIFECYCLES.join(", ")}, ${ARCHIVE_DIR})`,
      );
    }
  }

  for (const lifecycle of LIFECYCLES) {
    for (const rel of listMd(resolve(noteRoot, lifecycle), lifecycle)) {
      const segs = rel.split("/");
      const file = basename(rel);
      if (file === "INDEX.md") {
        errors.push(`structure: ${rel} — INDEX.md is forbidden`);
        continue;
      }
      if (segs.length === 2 && SUBDIR_ALLOWLIST.has(segs[1])) continue;
      if (segs.length !== 3) {
        errors.push(
          `structure: ${rel} — expected {lifecycle}/{class}/yyyy-mm-dd-topic.md (got depth ${segs.length})`,
        );
        continue;
      }
      const [, cls, filename] = segs;
      if (!CLASSES.includes(cls)) {
        errors.push(
          `structure: ${rel} — unknown class "${cls}" (allowed: ${CLASSES.join(", ")})`,
        );
        continue;
      }
      if (!FILENAME_RE.test(filename)) {
        errors.push(
          `structure: ${rel} — filename must match yyyy-mm-dd-topic.md`,
        );
        continue;
      }
      notes.push({
        lifecycle,
        cls,
        filename,
        rel,
        fullPath: resolve(noteRoot, rel),
        date: filename.slice(0, 10),
      });
    }
  }

  return { exists: true, notes, errors };
}

export function walkArchivedNotes(noteRoot) {
  const archivedDir = join(noteRoot, ARCHIVE_DIR);
  const notes = [];
  const errors = [];
  if (!existsSync(archivedDir)) {
    return { exists: false, notes, errors };
  }

  for (const relFromArchived of listMd(archivedDir)) {
    const fullPath = resolve(archivedDir, relFromArchived);
    const normalizedRel = toPosix(relative(archivedDir, fullPath));
    const rel = `${ARCHIVE_DIR}/${normalizedRel}`;
    const segs = normalizedRel.split("/");
    const file = basename(normalizedRel);

    if (file === "INDEX.md") {
      errors.push(`archived: ${rel} — INDEX.md is forbidden`);
      continue;
    }
    if (segs.length === 1 && SUBDIR_ALLOWLIST.has(segs[0])) continue;
    if (segs.length !== 2) {
      errors.push(
        `archived: ${rel} — expected archived/{class}/yyyy-mm-dd-topic.md`,
      );
      continue;
    }
    const [cls, filename] = segs;
    if (!CLASSES.includes(cls)) {
      errors.push(`archived: ${rel} — unknown class "${cls}"`);
      continue;
    }
    if (!FILENAME_RE.test(filename)) {
      errors.push(
        `archived: ${rel} — filename must match yyyy-mm-dd-topic.md`,
      );
      continue;
    }
    notes.push({
      lifecycle: ARCHIVE_DIR,
      cls,
      filename,
      rel,
      relFromArchived: normalizedRel,
      fullPath,
      date: filename.slice(0, 10),
    });
  }

  return { exists: true, notes, errors };
}
