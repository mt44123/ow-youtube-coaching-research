/**
 * @param {object} e
 * @param {string} e.id
 * @param {string} e.title
 * @param {string} e.url
 * @param {string} e.channel
 * @param {string} e.language
 * @param {string} e.type
 * @param {string} e.level
 * @param {string} e.focus
 * @param {string} e.format
 * @param {string} e.length_note
 * @param {string} e.published_or_updated
 * @param {string} e.why_include
 * @param {string} e.caveats
 * @param {string} e.confidence
 * @param {string} e.sources_checked
 */
export function entryToMarkdownTable(e) {
  const rows = [
    ["id", e.id],
    ["title", e.title],
    ["url", e.url],
    ["channel", e.channel],
    ["language", e.language],
    ["type", e.type],
    ["level", e.level],
    ["focus", e.focus],
    ["format", e.format],
    ["length_note", e.length_note],
    ["published_or_updated", e.published_or_updated],
    ["why_include", e.why_include],
    ["caveats", e.caveats],
    ["confidence", e.confidence],
    ["sources_checked", e.sources_checked],
  ];
  const lines = [
    `#### ${e.id}`,
    "",
    "| 項目 | 内容 |",
    "| --- | --- |",
    ...rows.map(([k, v]) => `| ${k} | ${String(v ?? "").replace(/\|/g, "\\|")} |`),
    "",
  ];
  return lines.join("\n");
}

/**
 * @param {{ date: string, summary: string, entries: object[], queries: string[] }} batch
 */
export function buildBatchMarkdown(batch) {
  const header = [
    `## 追記 — 自動調査 ${batch.date}`,
    "",
    `> 自動パイプライン候補。全編視聴なし。Kitsune本番非連動。`,
    "",
    `### 実行メモ`,
    "",
    `| 項目 | 内容 |`,
    `| --- | --- |`,
    `| date | ${batch.date} |`,
    `| queries | ${batch.queries.join(" / ") || "(none)"} |`,
    `| candidates | ${batch.entries.length} |`,
    `| summary | ${batch.summary} |`,
    "",
    `### 候補`,
    "",
  ];
  if (!batch.entries.length) {
    return header.join("\n") + "_（新規候補なし）_\n";
  }
  return header.join("\n") + batch.entries.map(entryToMarkdownTable).join("\n");
}
