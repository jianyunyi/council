export function parseDiff(raw = "") {
  const files = [];
  let file,
    oldLine,
    newLine,
    inHunk = false;
  for (const content of raw.split(/\r?\n/)) {
    if (content.startsWith("diff --git ")) {
      file = {
        filePath: content.split(" b/").at(-1),
        additions: 0,
        deletions: 0,
        lines: [],
      };
      files.push(file);
      inHunk = false;
      continue;
    }
    if (!file) continue;
    if (!inHunk && content.startsWith("+++ b/"))
      file.filePath = content.slice(6);
    const h = content.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (h) {
      oldLine = Number(h[1]);
      newLine = Number(h[2]);
      inHunk = true;
      file.lines.push({ type: "hunk", content });
      continue;
    }
    if (!inHunk || !content) continue;
    const line = { content: content.slice(1) };
    if (content[0] === "+") {
      file.additions++;
      file.lines.push({ ...line, type: "add", newLine: newLine++ });
    } else if (content[0] === "-") {
      file.deletions++;
      file.lines.push({ ...line, type: "remove", oldLine: oldLine++ });
    } else if (content[0] === " ")
      file.lines.push({
        ...line,
        type: "context",
        oldLine: oldLine++,
        newLine: newLine++,
      });
    else file.lines.push({ content, type: "hunk" });
  }
  return files;
}
