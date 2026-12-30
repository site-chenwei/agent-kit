/**
 * Unified, non-short-circuiting validators for Agent Note tree/links,
 * canonical Markdown format, and frozen archived manifest seals.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { extractMarkdownLinks, maskMarkdown, normalizeText } from "./markdown.mjs";
import { ARCHIVE_DIR, toPosix, walkActiveNotes, walkArchivedNotes } from "./tree.mjs";

const STATUS_RE = {
  proposed: /^Status: proposed$/,
  implemented: /^Status: implemented$/,
  rejected: /^Status: rejected — \S.+$/,
};

const STATUS_HINT = {
  proposed: "`Status: proposed`",
  implemented: "`Status: implemented`",
  rejected: "`Status: rejected — <reason>`",
};

const ANY_STATUS_RE = /^Status: (?:proposed|implemented|rejected — \S.+)$/;

const REQUIRED_SECTIONS = {
  proposed: [
    "## Problem",
    "## Proposal",
    "## Alternatives considered",
    "## Acceptance criteria",
    "## Risks",
  ],
  implemented: [
    "## Problem",
    "## Decision",
    "## Alternatives considered",
    "## Consequences",
  ],
  rejected: ["## Problem", "## Proposal", "## Alternatives considered"],
};

const BANNED_IMPLEMENTED = new Set([
  "## proposal",
  "## plan",
  "## migration plan",
  "## acceptance criteria",
]);

const TITLE_RE = /^# Agent Note: \S/;
const ARCHIVED_DATE_RE = /^Archived: \d{4}-\d{2}-\d{2}$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isValidManifest(value) {
  if (!isPlainObject(value) || value.version !== 1 || !isPlainObject(value.files)) {
    return false;
  }
  return Object.values(value.files).every((seal) => typeof seal === "string");
}

function headingBase(heading) {
  return heading.replace(/[（(].*$/, "").trimEnd();
}

export function sealOfFile(filePath) {
  return `sha256:${createHash("sha256").update(readFileSync(filePath)).digest("hex")}`;
}

export function verifyTreeAndLinks(noteRoot, walked = null) {
  const { exists, notes, errors: walkErrors } = walked ?? walkActiveNotes(noteRoot);
  const errors = [...walkErrors];

  for (const note of notes) {
    const content = readFileSync(note.fullPath, "utf8");
    const links = extractMarkdownLinks(content);
    for (const link of links) {
      const resolvedTarget = resolve(dirname(note.fullPath), link.fileTarget);
      if (resolvedTarget !== noteRoot && !resolvedTarget.startsWith(noteRoot + sep)) {
        continue;
      }
      if (!existsSync(resolvedTarget)) {
        errors.push(
          `link: ${note.rel}:${link.line} -> "${link.rawTarget}" target file does not exist`,
        );
      }
    }
  }

  return { exists, notes, errors };
}

export function verifyFormat(noteRoot, activeNotes = null) {
  const notes = activeNotes ?? walkActiveNotes(noteRoot).notes;
  const errors = [];

  for (const note of notes) {
    const fail = (msg) => errors.push(`format: ${note.rel} — ${msg}`);
    const raw = readFileSync(note.fullPath, "utf8");
    const { lines, strippedLines } = maskMarkdown(raw);

    if (!TITLE_RE.test(lines[0] ?? "")) {
      fail("line 1 must be `# Agent Note: <title>`");
    }
    if (lines[1] !== "") {
      fail("line 2 must be blank");
    }

    const statusRule = STATUS_RE[note.lifecycle];
    const line3 = lines[2] ?? "";
    const statusOk = statusRule.test(line3);
    if (!statusOk) {
      fail(`line 3 must be ${STATUS_HINT[note.lifecycle]}`);
    }
    if (lines[3] !== "") {
      fail("line 4 must be blank");
    }

    if (statusOk) {
      const statusCount = strippedLines.filter(
        (line) => !/^\s*>/.test(line) && ANY_STATUS_RE.test(line.trim()),
      ).length;
      if (statusCount !== 1) {
        fail("Status: line must appear exactly once");
      }
    }

    const h2Entries = [];
    for (let i = 0; i < strippedLines.length; i++) {
      const line = strippedLines[i];
      if (line.startsWith("## ")) {
        h2Entries.push({
          lineIndex: i,
          base: headingBase(line.trimEnd()),
        });
      }
    }

    const firstBase = h2Entries[0]?.base ?? "";
    if (firstBase !== "## Problem") {
      fail(
        `first section must be ## Problem (got ${JSON.stringify(firstBase || "<none>")})`,
      );
    }

    const required = REQUIRED_SECTIONS[note.lifecycle] ?? [];
    for (const reqHeading of required) {
      const idx = h2Entries.findIndex((entry) => entry.base === reqHeading);
      if (idx === -1) {
        fail(`missing required section ${reqHeading}`);
        continue;
      }
      const start = h2Entries[idx].lineIndex + 1;
      const end = h2Entries[idx + 1]?.lineIndex ?? strippedLines.length;
      const hasContent = strippedLines
        .slice(start, end)
        .some((line) => line.trim().length > 0);
      if (!hasContent) {
        fail(`section ${reqHeading} must not be empty`);
      }
    }

    if (note.lifecycle === "implemented") {
      for (const entry of h2Entries) {
        if (BANNED_IMPLEMENTED.has(entry.base.toLowerCase())) {
          fail(`banned section in implemented note: ${entry.base}`);
        }
      }
    }
  }

  return { notes, errors };
}

function findNearestExistingDir(targetDir, fallbackDir) {
  let current = targetDir;
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) return fallbackDir;
    current = parent;
  }
  return current;
}

function gitRun(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
}

function checkGitAppendOnly(noteRoot, manifestPath, manifest, cwd, env, errors, warnings) {
  const probeDir = findNearestExistingDir(noteRoot, cwd);
  let repoRoot = null;
  try {
    repoRoot = gitRun(["rev-parse", "--show-toplevel"], probeDir).trim();
  } catch {
    warnings.push(
      "not a git repository — append-only check skipped (seal hashes still verified against disk)",
    );
    return;
  }

  const explicitBase = env.AGENT_NOTE_ARCHIVE_BASE_REF || "";
  const baseRef = explicitBase || "HEAD";
  if (/^0+$/.test(baseRef)) {
    warnings.push(
      "baseline ref is all-zero (new branch); append-only check skipped",
    );
    return;
  }

  try {
    gitRun(["rev-parse", "--verify", "--quiet", `${baseRef}^{commit}`], repoRoot);
  } catch {
    if (explicitBase) {
      errors.push(
        `archived: AGENT_NOTE_ARCHIVE_BASE_REF "${baseRef}" not found in git history (ensure fetch-depth: 0)`,
      );
    } else {
      warnings.push(
        "git repository has no commits yet — append-only check skipped",
      );
    }
    return;
  }

  const manifestRel = toPosix(relative(repoRoot, manifestPath));
  if (manifestRel.startsWith("..")) {
    warnings.push(
      "manifest is outside git repository — append-only check skipped",
    );
    return;
  }

  try {
    gitRun(["cat-file", "-e", `${baseRef}:${manifestRel}`], repoRoot);
  } catch {
    // Manifest did not exist at baseline ref.
    return;
  }

  let baselineRaw;
  try {
    baselineRaw = gitRun(["show", `${baseRef}:${manifestRel}`], repoRoot);
  } catch (err) {
    errors.push(
      `archived: failed to read baseline manifest at ${baseRef}:${manifestRel} (${err.message})`,
    );
    return;
  }

  let baseline;
  try {
    baseline = JSON.parse(baselineRaw);
  } catch {
    errors.push(`archived: archived/manifest.json at ${baseRef} is not valid JSON`);
    return;
  }
  if (!isValidManifest(baseline)) {
    errors.push(
      `archived: archived/manifest.json at ${baseRef} has invalid shape (expected { version: 1, files: {} })`,
    );
    return;
  }

  for (const [key, seal] of Object.entries(baseline.files)) {
    if (manifest.files[key] === undefined) {
      errors.push(
        `archived: ${key} — seal removed relative to ${baseRef}; archived seals are append-only`,
      );
    } else if (manifest.files[key] !== seal) {
      errors.push(
        `archived: ${key} — seal modified relative to ${baseRef}; archived seals are append-only`,
      );
    }
  }
}

export function verifyArchived(
  noteRoot,
  { write = false, cwd = process.cwd(), env = process.env } = {},
) {
  const { notes, errors: walkErrors } = walkArchivedNotes(noteRoot);
  const errors = [...walkErrors];
  const warnings = [];
  const archivedDir = join(noteRoot, ARCHIVE_DIR);

  for (const note of notes) {
    const fail = (msg) => errors.push(`archived: ${note.rel} — ${msg}`);
    const lines = normalizeText(readFileSync(note.fullPath, "utf8")).split("\n");
    if (!TITLE_RE.test(lines[0] ?? "")) {
      fail("line 1 must be `# Agent Note: <title>`");
    }
    if (lines[1] !== "") fail("line 2 must be blank");
    if (lines[2] !== "Status: implemented") {
      fail("line 3 must be `Status: implemented`");
    }
    if (!ARCHIVED_DATE_RE.test(lines[3] ?? "")) {
      fail("line 4 must be `Archived: YYYY-MM-DD` immediately below Status");
    }
    if (lines[4] !== "") fail("line 5 must be blank after Archived");
  }

  const manifestPath = join(archivedDir, "manifest.json");
  let manifest = { version: 1, files: {} };
  if (existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
      if (!isValidManifest(parsed)) {
        errors.push(
          "archived: archived/manifest.json is invalid (expected { version: 1, files: {} })",
        );
      } else {
        manifest = parsed;
      }
    } catch {
      errors.push(
        "archived: archived/manifest.json is invalid (expected { version: 1, files: {} })",
      );
    }
  } else if (notes.length > 0 && !write) {
    errors.push(
      "archived: archived/manifest.json missing — run `notes.mjs verify --write` to seal existing archived notes",
    );
  }

  for (const note of notes) {
    const key = note.rel;
    const expected = manifest.files[key];
    const actual = sealOfFile(note.fullPath);
    if (expected === undefined) {
      if (write) {
        manifest.files[key] = actual;
      } else {
        errors.push(
          `archived: ${key} — missing seal in manifest.json (run \`notes.mjs verify --write\`)`,
        );
      }
    } else if (expected !== actual) {
      errors.push(
        `archived: ${key} — seal mismatch: archived note was modified after sealing`,
      );
    }
  }

  for (const key of Object.keys(manifest.files)) {
    const resolvedKey = resolve(noteRoot, key);
    if (
      !key.startsWith(`${ARCHIVE_DIR}/`) ||
      key.includes("..") ||
      !resolvedKey.startsWith(archivedDir + sep)
    ) {
      errors.push(`archived: ${key} — invalid manifest key`);
      continue;
    }
    if (!existsSync(resolvedKey)) {
      errors.push(`archived: ${key} — sealed entry has no file on disk`);
    }
  }

  checkGitAppendOnly(noteRoot, manifestPath, manifest, cwd, env, errors, warnings);

  if (errors.length === 0 && write && notes.length > 0) {
    mkdirSync(archivedDir, { recursive: true });
    const sortedFiles = Object.fromEntries(
      Object.entries(manifest.files).sort(([a], [b]) => a.localeCompare(b)),
    );
    writeFileSync(
      manifestPath,
      JSON.stringify({ version: 1, files: sortedFiles }, null, 2) + "\n",
      "utf8",
    );
  }

  return {
    count: notes.length,
    sealCount: Object.keys(manifest.files).length,
    errors,
    warnings,
  };
}

export function runVerify(
  noteRoot,
  { mode = "all", write = false, cwd = process.cwd(), env = process.env } = {},
) {
  const errors = [];
  const warnings = [];
  const summaries = [];

  const wantTree = mode === "all" || mode === "tree";
  const wantFormat = mode === "all" || mode === "format";
  const wantArchived = mode === "all" || mode === "archived";

  let walked = null;
  if (wantTree || wantFormat) {
    walked = walkActiveNotes(noteRoot);
  }

  if (wantTree) {
    const res = verifyTreeAndLinks(noteRoot, walked);
    errors.push(...res.errors);
    summaries.push(`ok: ${res.notes.length} note(s) tree and relative links verified`);
  }

  if (wantFormat) {
    const res = verifyFormat(noteRoot, walked.notes);
    errors.push(...res.errors);
    summaries.push(`ok: ${res.notes.length} note(s) format verified`);
  }

  if (wantArchived) {
    const res = verifyArchived(noteRoot, { write, cwd, env });
    errors.push(...res.errors);
    warnings.push(...res.warnings);
    summaries.push(
      `ok: ${res.count} archived note(s) verified, ${res.sealCount} seal(s) in manifest`,
    );
  }

  for (const warning of warnings) {
    console.warn(`warning: ${warning}`);
  }

  if (errors.length > 0) {
    for (const err of errors) console.error(err);
    return 1;
  }

  if ((wantTree || wantFormat) && !walked.exists) {
    console.log(`ok: 0 note(s) verified (${noteRoot} does not exist yet)`);
    return 0;
  }

  for (const line of summaries) console.log(line);
  return 0;
}
