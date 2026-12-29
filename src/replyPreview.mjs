export function toReplyPreview(message, inlineCode) {
  const text = message.Text;
  const toolCalls = Array.isArray(message.ToolCalls)
    ? message.ToolCalls.map((tc) => ({
        id: tc.id || tc.ID,
        name: tc.name || tc.Name,
        status: tc.status || tc.Status || "done",
        summary: tc.summary || tc.Summary || "",
        error: tc.error || tc.Error || "",
      }))
    : [];
  if (!message.Model || message.Failed) {
    return toolCalls.length ? { content: text, toolCalls } : { content: text };
  }
  const preview = { content: text };
  if (toolCalls.length) {
    preview.toolCalls = toolCalls;
    preview.stepsSummary = `调用 ${toolCalls.length} 次工具`;
  }
  if (message.Mode) {
    preview.workedFor = message.Stage;
    preview.steps = [
      { id: "reply", label: message.Who + " · " + message.Model, status: "done", duration: "" },
      ...toolCalls.map((tc, index) => ({
        id: tc.id || `tool-${index}`,
        label: tc.summary ? `${tc.name} · ${tc.summary}` : tc.name,
        status: tc.status === "error" ? "pending" : "done",
        duration: "",
      })),
      { id: "saved", label: "已保存到当前议题", status: "done", duration: "" },
    ];
  }
  const block = inlineCode && text.match(/\x60{3}([\w+-]*)\r?\n([\s\S]*?)\x60{3}/);
  if (block && block[2].trim()) {
    preview.originalText = text;
    preview.content = text.replace(block[0], "").trim();
    preview.codeChange = {
      action: "preview", filePath: block[1] || "code", snippet: block[2].trimEnd(),
      additions: 0, deletions: 0,
    };
  }
  return preview;
}
