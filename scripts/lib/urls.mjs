/**
 * Normalize YouTube / related URLs for dedupe.
 * @param {string} raw
 * @returns {string|null}
 */
export function normalizeUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  let s = raw.trim();
  // Take first URL-looking token if cell has notes
  const m = s.match(/https?:\/\/[^\s）)\]]+/i);
  if (m) s = m[0];
  s = s.replace(/[),.]+$/, "");

  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }

  const host = u.hostname.replace(/^www\./, "").toLowerCase();

  if (host === "youtu.be") {
    const id = u.pathname.replace(/^\//, "").split("/")[0];
    if (!id) return null;
    return `https://www.youtube.com/watch?v=${id}`;
  }

  if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    if (u.pathname === "/watch") {
      const v = u.searchParams.get("v");
      if (!v) return null;
      return `https://www.youtube.com/watch?v=${v}`;
    }
    if (u.pathname === "/playlist") {
      const list = u.searchParams.get("list");
      if (!list) return null;
      return `https://www.youtube.com/playlist?list=${list}`;
    }
    if (u.pathname.startsWith("/shorts/")) {
      const id = u.pathname.split("/")[2];
      if (!id) return null;
      return `https://www.youtube.com/watch?v=${id}`;
    }
    if (u.pathname.startsWith("/channel/") || u.pathname.startsWith("/c/") || u.pathname.startsWith("/@")) {
      // Keep path without query for channel hubs
      return `https://www.youtube.com${u.pathname.replace(/\/$/, "")}`;
    }
    if (u.pathname.startsWith("/embed/")) {
      const id = u.pathname.split("/")[2];
      if (!id) return null;
      return `https://www.youtube.com/watch?v=${id}`;
    }
  }

  if (host === "bilibili.com" || host === "www.bilibili.com" || host === "b23.tv") {
    return `https://${host === "b23.tv" ? "b23.tv" : "www.bilibili.com"}${u.pathname.replace(/\/$/, "")}`;
  }

  // Other hubs: strip tracking params
  u.hash = "";
  ["si", "feature", "pp", "utm_source", "utm_medium", "utm_campaign", "fbclid"].forEach((k) =>
    u.searchParams.delete(k)
  );
  return u.toString().replace(/\/$/, "");
}

/**
 * Suggest a stable id slug from language + title/channel.
 * @param {string} language
 * @param {string} title
 * @param {string} channel
 * @param {"video"|"playlist"|"channel"} kind
 */
export function suggestId(language, title, channel, kind = "video") {
  const lang = (language || "xx").toLowerCase().replace(/[^a-z0-9-]/g, "");
  const base = `${channel || ""} ${title || ""}`
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = kind === "playlist" ? "-playlist" : kind === "channel" ? "-channel" : "";
  const slug = (base || "item").replace(/-+/g, "-");
  return `${lang}-${slug}${suffix}`.replace(/-+/g, "-").replace(/-$/, "");
}
