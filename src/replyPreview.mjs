export function toReplyPreview(message, inlineCode) {
  const text = message.Text;
  if (!message.Model || message.Failed) return { content: text };
  const preview = { content: text };
  if (message.Mode) {
    preview.workedFor = message.Stage;
    preview.steps = [
      { id: "reply", label: message.Who + " · " + message.Model, status: "done", duration: "" },
      { id: "saved", label: "已保存到当前议题", status: "done", duration: "" },
    ];
  }
  const block = inlineCode && text.match(/\x60{3}([\w+-]*)\r?\n([\s\S]*?)\x60{3}/);
  if (block && block[2].trim()) {
    preview.content = text.replace(block[0], "").trim();
    preview.codeChange = {
      action: "preview", filePath: block[1] || "code", snippet: block[2].trimEnd(),
      additions: 0, deletions: 0,
    };
  }
  return preview;
}
