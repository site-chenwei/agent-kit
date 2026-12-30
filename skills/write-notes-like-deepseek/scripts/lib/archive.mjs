/**
 * Archive an implemented Agent Note with strict pre-flight checks,
 * SHA-256 manifest sealing, inbound link reporting, and optional successor link.
 */
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { extractMarkdownLinks, extractTitle, normalizeText } from "./markdown.mjs";
import {
  ARCHIVE_DIR,
  CLASSES,
  FILENAME_RE,
  LIFECYCLES,
  toPosix,
  walkActiveNotes,
} from "./tree.mjs";
import { isValidManifest, sealOfFile } from "./verify.mjs";

function formatLocalDate(now) {
  const pad2 = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function parseArchiveArgs(args) {
  let targetArg = null;
  let supersededByArg = null;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--superseded-by") {
      if (i + 1 >= args.length || !args[i + 1]) {
        return { error: "Error: --superseded-by requires a note path" };
      }
      if (supersededByArg !== null) {
        return { error: "Error: --superseded-by may only be specified once" };
      }
      supersededByArg = args[++i];
      continue;
    }
    if (arg.startsWith("-")) {
      return { error: `Error: unknown flag "${arg}"` };
    }
    if (targetArg !== null) {
      return { error: `Error: unexpected extra argument "${arg}"` };
    }
    targetArg = arg;
  }

  if (!targetArg) {
    return {
      error:
        "Usage: node <skill-dir>/scripts/notes.mjs archive <note> [--superseded-by <new-note>]",
    };
  }

  return { targetArg, supersededByArg };
}

export function runArchive(
  noteRoot,
  args,
  { cwd = process.cwd(), now = new Date() } = {},
) {
  const parsed = parseArchiveArgs(args);
  if (parsed.error) {
    console.error(parsed.error);
    return 2;
  }

  const targetPath = resolve(cwd, parsed.targetArg);
  if (!existsSync(targetPath)) {
    console.error(`Error: target note not found at ${targetPath}`);
    return 1;
  }

  const relToRoot = toPosix(relative(noteRoot, targetPath));
  const segs = relToRoot.split("/");
  if (relToRoot.startsWith("..") || segs.length !== 3 || segs[0] !== "implemented") {
    console.error(
      `Error: only notes in implemented/{class}/yyyy-mm-dd-topic.md can be archived (got: ${relToRoot})`,
    );
    return 1;
  }

  const [, cls, filename] = segs;
  if (!CLASSES.includes(cls)) {
    console.error(`Error: unknown class "${cls}"`);
    return 1;
  }
  if (!FILENAME_RE.test(filename)) {
    console.error(`Error: filename must match yyyy-mm-dd-topic.md (got: ${filename})`);
    return 1;
  }

  let successorPath = null;
  let successorRel = null;
  if (parsed.supersededByArg) {
    successorPath = resolve(cwd, parsed.supersededByArg);
    if (!existsSync(successorPath)) {
      console.error(`Error: --superseded-by target not found at ${successorPath}`);
      return 1;
    }
    if (successorPath === targetPath) {
      console.error("Error: --superseded-by cannot point to the note being archived");
      return 1;
    }
    successorRel = toPosix(relative(noteRoot, successorPath));
    const successorSegs = successorRel.split("/");
    if (
      successorRel.startsWith("..") ||
      successorSegs.length !== 3 ||
      !LIFECYCLES.includes(successorSegs[0]) ||
      !CLASSES.includes(successorSegs[1]) ||
      !FILENAME_RE.test(successorSegs[2])
    ) {
      console.error(
        `Error: --superseded-by target must be an active note in {lifecycle}/{class}/yyyy-mm-dd-topic.md (got: ${successorRel})`,
      );
      return 1;
    }
  }

  const raw = readFileSync(targetPath, "utf8");
  const normalized = normalizeText(raw);
  const lines = normalized.split("\n");
  if (!/^# Agent Note: \S/.test(lines[0] ?? "")) {
    console.error("Error: line 1 must be `# Agent Note: <title>`");
    return 1;
  }
  if (lines[1] !== "") {
    console.error("Error: line 2 must be blank");
    return 1;
  }
  if (lines[2] !== "Status: implemented") {
    console.error("Error: line 3 must be `Status: implemented` to be archived");
    return 1;
  }
  if (lines[3] !== "") {
    if ((lines[3] ?? "").startsWith("Archived:")) {
      console.error("Error: active note already carries an `Archived:` header line");
    } else {
      console.error("Error: line 4 must be blank");
    }
    return 1;
  }

  const archivedDir = join(noteRoot, ARCHIVE_DIR, cls);
  const archivedPath = join(archivedDir, filename);
  if (existsSync(archivedPath)) {
    console.error(`Error: target archived note already exists at ${archivedPath}`);
    return 1;
  }

  const manifestPath = join(noteRoot, ARCHIVE_DIR, "manifest.json");
  let manifest = { version: 1, files: {} };
  if (existsSync(manifestPath)) {
    try {
      const existing = JSON.parse(readFileSync(manifestPath, "utf8"));
      if (!isValidManifest(existing)) {
        console.error(
          `Error: existing ${manifestPath} has invalid shape (refusing to overwrite)`,
        );
        return 1;
      }
      manifest = existing;
    } catch {
      console.error(
        `Error: existing ${manifestPath} is not valid JSON (refusing to overwrite)`,
      );
      return 1;
    }
  }

  // All pre-flight checks passed; apply mutations.
  const today = formatLocalDate(now);
  const oldTitle = extractTitle(normalized) || basename(filename, ".md");
  lines.splice(3, 0, `Archived: ${today}`);
  const updatedContent = lines.join("\n").replace(/\n*$/, "\n");

  mkdirSync(archivedDir, { recursive: true });
  writeFileSync(archivedPath, updatedContent, "utf8");
  unlinkSync(targetPath);
  console.log(`Moved: ${relToRoot} -> ${ARCHIVE_DIR}/${cls}/${filename}`);

  const newArchivedRel = `${ARCHIVE_DIR}/${cls}/${filename}`;
  const seal = sealOfFile(archivedPath);
  manifest.files[newArchivedRel] = seal;
  const sortedFiles = Object.fromEntries(
    Object.entries(manifest.files).sort(([a], [b]) => a.localeCompare(b)),
  );
  writeFileSync(
    manifestPath,
    JSON.stringify({ version: 1, files: sortedFiles }, null, 2) + "\n",
    "utf8",
  );
  console.log(`Sealed in archived/manifest.json with hash ${seal.slice(0, 16)}...`);

  const { notes } = walkActiveNotes(noteRoot);
  const inboundFound = [];
  for (const note of notes) {
    const links = extractMarkdownLinks(readFileSync(note.fullPath, "utf8"));
    for (const link of links) {
      const resolvedTarget = resolve(dirname(note.fullPath), link.fileTarget);
      if (resolvedTarget === targetPath) {
        inboundFound.push(note.rel);
        break;
      }
    }
  }

  if (inboundFound.length > 0) {
    console.log("\n[Notice] Active notes still linking to the archived note:");
    for (const rel of inboundFound) console.log(`  - ${rel}`);
    console.log("Update their relative markdown links before committing.");
  } else {
    console.log("\nNo active notes link to this archived note.");
  }

  if (successorPath && successorRel) {
    const relLink = toPosix(relative(dirname(successorPath), archivedPath));
    const newRaw = normalizeText(readFileSync(successorPath, "utf8"));
    if (!newRaw.includes(newArchivedRel) && !newRaw.includes(relLink)) {
      writeFileSync(
        successorPath,
        `${newRaw.replace(/\s*$/, "")}\n\n[历史快照：${oldTitle}](${relLink})\n`,
        "utf8",
      );
      console.log(`Linked from ${successorRel}: [历史快照：${oldTitle}](${relLink})`);
    }
  }

  return 0;
}
