/**
 * @param {string|undefined} webhookUrl
 * @param {string} content
 */
export async function notifyDiscord(webhookUrl, content) {
  if (!webhookUrl) {
    console.log("[discord] skipped (no DISCORD_WEBHOOK_URL)");
    return;
  }
  const text = content.length > 1900 ? content.slice(0, 1900) + "…" : content;
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: text }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.warn(`[discord] notify failed: ${res.status} ${body}`);
  }
}
