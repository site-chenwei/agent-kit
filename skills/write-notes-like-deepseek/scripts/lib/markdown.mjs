/**
 * Shared Markdown normalization, masking, link extraction, and title helpers.
 * Zero dependencies; compatible with Node.js >=18.
 */

/** Strip UTF-8 BOM and normalize CRLF/CR line endings to LF. */
export function normalizeText(raw) {
  return raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

/**
 * Scan a single line outside a code fence for HTML comments and inline code spans.
 * Inline code spans are opaque to comment markers so `` `<!--` `` never masks the rest of the note.
 */
function scanLine(line, inComment) {
  let stripped = "";
  let noCode = "";
  let i = 0;

  while (i < line.length) {
    if (inComment) {
      const closeIdx = line.indexOf("-->", i);
      if (closeIdx === -1) {
        return { stripped, noCode, inComment: true };
      }
      i = closeIdx + 3;
      inComment = false;
      continue;
    }

    if (line.startsWith("<!--", i)) {
      inComment = true;
      i += 4;
      continue;
    }

    if (line[i] === "`") {
      let tickEnd = i;
      while (tickEnd < line.length && line[tickEnd] === "`") tickEnd++;
      const tickLen = tickEnd - i;
      const ticks = line.slice(i, tickEnd);

      // CommonMark inline code span closes only with an exact-length backtick run.
      let closePos = -1;
      let j = tickEnd;
      while (j < line.length) {
        if (line[j] === "`") {
          let runEnd = j;
          while (runEnd < line.length && line[runEnd] === "`") runEnd++;
          if (runEnd - j === tickLen) {
            closePos = runEnd;
            break;
          }
          j = runEnd;
        } else {
          j++;
        }
      }

      if (closePos !== -1) {
        const span = line.slice(i, closePos);
        stripped += span;
        noCode += " ".repeat(span.length);
        i = closePos;
        continue;
      }

      stripped += ticks;
      noCode += ticks;
      i = tickEnd;
      continue;
    }

    stripped += line[i];
    noCode += line[i];
    i++;
  }

  return { stripped, noCode, inComment };
}

/**
 * Normalize BOM/CRLF and mask CommonMark fenced code blocks, HTML comments,
 * and (in `noCodeLines`) inline code spans.
 */
export function maskMarkdown(raw) {
  const lines = normalizeText(raw).split("\n");
  const strippedLines = new Array(lines.length);
  const noCodeLines = new Array(lines.length);

  let fenceChar = "";
  let fenceLen = 0;
  let inComment = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (fenceChar) {
      strippedLines[i] = "";
      noCodeLines[i] = "";
      const closeRe = new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(line)) {
        fenceChar = "";
        fenceLen = 0;
      }
      continue;
    }

    if (!inComment) {
      const backtickOpen = /^\s{0,3}(`{3,})[^`]*$/.exec(line);
      const tildeOpen = /^\s{0,3}(~{3,})/.exec(line);
      if (backtickOpen) {
        fenceChar = "`";
        fenceLen = backtickOpen[1].length;
        strippedLines[i] = "";
        noCodeLines[i] = "";
        continue;
      }
      if (tildeOpen) {
        fenceChar = "~";
        fenceLen = tildeOpen[1].length;
        strippedLines[i] = "";
        noCodeLines[i] = "";
        continue;
      }
    }

    const scanned = scanLine(line, inComment);
    strippedLines[i] = scanned.stripped;
    noCodeLines[i] = scanned.noCode;
    inComment = scanned.inComment;
  }

  return { lines, strippedLines, noCodeLines };
}

const LINK_RE = /\[[^\]]+\]\(([^)]+)\)/g;

/**
 * Extract local relative Markdown links from unmasked prose lines.
 * Supports CommonMark `<destination>` and optional titles after whitespace.
 */
export function extractMarkdownLinks(raw) {
  const { noCodeLines } = maskMarkdown(raw);
  const links = [];

  for (let i = 0; i < noCodeLines.length; i++) {
    const line = noCodeLines[i];
    LINK_RE.lastIndex = 0;
    let match;
    while ((match = LINK_RE.exec(line)) !== null) {
      const dest = match[1]?.trim() ?? "";
      if (!dest) continue;

      let rawTarget = "";
      if (dest.startsWith("<")) {
        const end = dest.indexOf(">");
        if (end === -1) continue;
        rawTarget = dest.slice(1, end).trim();
      } else {
        rawTarget = dest.split(/\s+/)[0] ?? "";
      }

      if (
        !rawTarget ||
        rawTarget.startsWith("http://") ||
        rawTarget.startsWith("https://") ||
        rawTarget.startsWith("mailto:") ||
        rawTarget.startsWith("#") ||
        rawTarget.includes("…")
      ) {
        continue;
      }

      const fileTarget = rawTarget.split("#")[0];
      if (!fileTarget) continue;
      links.push({ line: i + 1, rawTarget, fileTarget });
    }
  }

  return links;
}

/** Extract the title from line 1 (`# Agent Note: <title>`). */
export function extractTitle(raw) {
  const firstLine = normalizeText(raw).split("\n", 1)[0] ?? "";
  const match = /^# Agent Note: (.+)$/.exec(firstLine);
  return match ? match[1].trim() : "";
}
