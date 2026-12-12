#!/usr/bin/env node
/**
 * Free-tier YouTube coaching catalog discovery pipeline.
 * - Rotates search terms
 * - Caps search.list usage (default budget 10/run, hard day cap 90)
 * - Dedupes against known ids/urls
 * - Emits candidates/追記-YYYYMMDD.md
 * - Never calls Kitsune production
 *
 * Env:
 *   YOUTUBE_API_KEY (required for live search)
 *   DISCORD_WEBHOOK_URL (optional)
 *   DRY_RUN=1 (skip API; rotate cursor only / smoke)
 *   SEARCHES_PER_RUN (override)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { shouldExclude, classifyEntry } from "./lib/classify.mjs";
import { notifyDiscord } from "./lib/discord.mjs";
import { buildBatchMarkdown } from "./lib/markdown.mjs";
import { normalizeUrl, suggestId } from "./lib/urls.mjs";
import { YoutubeClient, QuotaExceededError, relevanceLanguageFor } from "./lib/youtube.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const SEARCH_DAY_CAP = 90; // leave headroom under free 100/day
const OTHER_DAY_SOFT_CAP = 9000;

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function writeJson(p, obj) {
  fs.writeFileSync(p, JSON.stringify(obj, null, 2) + "\n");
}

/** Pacific date YYYY-MM-DD for YouTube quota reset alignment */
function pacificDate(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function utcDateStamp(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function ensureQuotaState(state) {
  const today = pacificDate();
  if (state.date_pt !== today) {
    return {
      date_pt: today,
      search_calls_used: 0,
      other_units_used: 0,
      last_stop_reason: null,
      last_run_at: null,
      last_run_summary: null,
    };
  }
  return state;
}

function parseIsoDuration(iso) {
  if (!iso) return null;
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return null;
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const s = Number(m[3] || 0);
  const totalMin = h * 60 + min + (s >= 30 ? 1 : 0);
  if (h) return `${h}時間超`;
  if (totalMin >= 40) return "長";
  if (totalMin >= 15) return "中";
  if (totalMin >= 5) return "短〜中";
  return "短";
}

function uniqueId(base, knownIds, usedInBatch) {
  let id = base;
  let n = 2;
  while (knownIds.has(id) || usedInBatch.has(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  return id;
}

async function main() {
  const termsPath = path.join(ROOT, "queries", "search-terms.json");
  const idsPath = path.join(ROOT, "data", "known-ids.json");
  const urlsPath = path.join(ROOT, "data", "known-urls.json");
  const quotaPath = path.join(ROOT, "data", "quota-state.json");

  const termsFile = readJson(termsPath);
  const idsFile = readJson(idsPath);
  const urlsFile = readJson(urlsPath);
  let quota = ensureQuotaState(readJson(quotaPath));

  const knownIds = new Set(idsFile.ids || []);
  const knownUrls = new Set(urlsFile.urls || []);
  const dryRun = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  const perRun = Number(process.env.SEARCHES_PER_RUN || termsFile.searches_per_run || 10);

  const remainingSearch = SEARCH_DAY_CAP - quota.search_calls_used;
  const plannedSearches = Math.min(perRun, Math.max(0, remainingSearch));

  const runStamp = new Date().toISOString();
  const batchDate = utcDateStamp();

  if (plannedSearches <= 0) {
    const reason = `search quota budget exhausted (${quota.search_calls_used}/${SEARCH_DAY_CAP} PT ${quota.date_pt})`;
    quota.last_stop_reason = reason;
    quota.last_run_at = runStamp;
    quota.last_run_summary = reason;
    writeJson(quotaPath, quota);
    await notifyDiscord(
      process.env.DISCORD_WEBHOOK_URL,
      `🛑 ow-youtube-coaching-research: quota stop\n${reason}`
    );
    console.log(reason);
    process.exit(0);
  }

  const terms = termsFile.terms || [];
  if (!terms.length) throw new Error("No search terms configured");

  let cursor = Number(termsFile.cursor || 0) % terms.length;
  const batchTerms = [];
  for (let i = 0; i < plannedSearches; i++) {
    batchTerms.push(terms[(cursor + i) % terms.length]);
  }
  const nextCursor = (cursor + plannedSearches) % terms.length;

  if (dryRun) {
    termsFile.cursor = nextCursor;
    writeJson(termsPath, termsFile);
    quota.last_run_at = runStamp;
    quota.last_run_summary = `DRY_RUN planned ${plannedSearches} searches; cursor -> ${nextCursor}`;
    writeJson(quotaPath, quota);
    const msg = `✅ dry-run ok: would search ${plannedSearches} terms; cursor ${cursor} -> ${nextCursor}`;
    console.log(msg);
    await notifyDiscord(process.env.DISCORD_WEBHOOK_URL, `🧪 ${msg}`);
    return;
  }

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    throw new Error("YOUTUBE_API_KEY is required (or set DRY_RUN=1)");
  }

  const client = new YoutubeClient(apiKey, {
    onSearch: () => {
      quota.search_calls_used += 1;
    },
    onOther: (n) => {
      quota.other_units_used += n;
    },
  });

  /** @type {object[]} */
  const entries = [];
  const usedInBatch = new Set();
  const queryLabels = [];
  let stopReason = null;
  let excluded = 0;
  let dupes = 0;

  try {
    for (const term of batchTerms) {
      if (quota.search_calls_used >= SEARCH_DAY_CAP) {
        stopReason = "hit SEARCH_DAY_CAP mid-run";
        break;
      }
      if (quota.other_units_used >= OTHER_DAY_SOFT_CAP) {
        stopReason = "hit OTHER_DAY_SOFT_CAP";
        break;
      }

      queryLabels.push(`${term.language}:${term.q}`);
      const search = await client.search(term.q, {
        maxResults: 8,
        relevanceLanguage: relevanceLanguageFor(term.language),
        type: term.intent === "playlist" ? "playlist" : "video,playlist",
      });

      const videoIds = [];
      const playlistIds = [];
      /** @type {Map<string, any>} */
      const snippetByKey = new Map();

      for (const item of search.items || []) {
        const kind = item.id?.kind;
        if (kind === "youtube#video" && item.id.videoId) {
          videoIds.push(item.id.videoId);
          snippetByKey.set(`v:${item.id.videoId}`, item.snippet);
        } else if (kind === "youtube#playlist" && item.id.playlistId) {
          playlistIds.push(item.id.playlistId);
          snippetByKey.set(`p:${item.id.playlistId}`, item.snippet);
        }
      }

      const [videos, playlists] = await Promise.all([
        client.videosList(videoIds),
        client.playlistsList(playlistIds),
      ]);

      for (const v of videos.items || []) {
        const sn = v.snippet || snippetByKey.get(`v:${v.id}`) || {};
        const title = sn.title || "";
        const description = sn.description || "";
        const channel = sn.channelTitle || "";
        const url = normalizeUrl(`https://www.youtube.com/watch?v=${v.id}`);
        if (!url) continue;

        const ex = shouldExclude({ title, description });
        if (ex.exclude) {
          excluded += 1;
          continue;
        }
        if (knownUrls.has(url)) {
          dupes += 1;
          continue;
        }

        const cls = classifyEntry({ title, description, intent: term.intent });
        const baseId = suggestId(term.language, title, channel, "video");
        const id = uniqueId(baseId, knownIds, usedInBatch);
        usedInBatch.add(id);
        knownIds.add(id);
        knownUrls.add(url);

        entries.push({
          id,
          title,
          url,
          channel,
          language: term.language,
          type: cls.type,
          level: cls.level,
          focus: cls.focus,
          format: "single_video",
          length_note: parseIsoDuration(v.contentDetails?.duration) || "unknown",
          published_or_updated: (sn.publishedAt || "").slice(0, 10) || "unknown",
          why_include: cls.why_include,
          caveats: cls.caveats,
          confidence: cls.confidence,
          sources_checked: "YouTube Data API search+videos.list（自動）",
        });
      }

      for (const p of playlists.items || []) {
        const sn = p.snippet || snippetByKey.get(`p:${p.id}`) || {};
        const title = sn.title || "";
        const description = sn.description || "";
        const channel = sn.channelTitle || "";
        const url = normalizeUrl(`https://www.youtube.com/playlist?list=${p.id}`);
        if (!url) continue;

        const ex = shouldExclude({ title, description });
        if (ex.exclude) {
          excluded += 1;
          continue;
        }
        if (knownUrls.has(url)) {
          dupes += 1;
          continue;
        }

        const cls = classifyEntry({ title, description, intent: term.intent || "playlist" });
        const baseId = suggestId(term.language, title, channel, "playlist");
        const id = uniqueId(baseId, knownIds, usedInBatch);
        usedInBatch.add(id);
        knownIds.add(id);
        knownUrls.add(url);

        const count = p.contentDetails?.itemCount;
        entries.push({
          id,
          title,
          url,
          channel,
          language: term.language,
          type: cls.type,
          level: cls.level,
          focus: cls.focus,
          format: "playlist",
          length_note: count != null ? `プレイリスト ${count} 本` : "playlist",
          published_or_updated: (sn.publishedAt || "").slice(0, 10) || "unknown",
          why_include: cls.why_include,
          caveats: cls.caveats,
          confidence: cls.confidence,
          sources_checked: "YouTube Data API search+playlists.list（自動）",
        });
      }
    }
  } catch (err) {
    if (err instanceof QuotaExceededError) {
      stopReason = `API quotaExceeded: ${err.message}`;
    } else {
      quota.last_stop_reason = String(err?.message || err);
      quota.last_run_at = runStamp;
      quota.last_run_summary = `failed: ${quota.last_stop_reason}`;
      writeJson(quotaPath, quota);
      await notifyDiscord(
        process.env.DISCORD_WEBHOOK_URL,
        `❌ ow-youtube-coaching-research failed\n${quota.last_stop_reason}`
      );
      throw err;
    }
  }

  // Advance cursor only for completed searches this run
  termsFile.cursor = nextCursor;
  writeJson(termsPath, termsFile);

  idsFile.ids = [...knownIds].sort();
  idsFile.updated_at = runStamp;
  urlsFile.urls = [...knownUrls].sort();
  urlsFile.updated_at = runStamp;
  writeJson(idsPath, idsFile);
  writeJson(urlsPath, urlsFile);

  const summary = [
    `candidates=${entries.length}`,
    `excluded=${excluded}`,
    `dupes=${dupes}`,
    `search_used=${quota.search_calls_used}/${SEARCH_DAY_CAP}`,
    `other_units=${quota.other_units_used}`,
    stopReason ? `stop=${stopReason}` : "ok",
  ].join(", ");

  const md = buildBatchMarkdown({
    date: batchDate,
    summary,
    entries,
    queries: queryLabels,
  });

  const outName = `追記-${batchDate}.md`;
  const outPath = path.join(ROOT, "candidates", outName);
  if (fs.existsSync(outPath) && entries.length) {
    fs.appendFileSync(outPath, "\n" + md);
  } else if (fs.existsSync(outPath) && !entries.length) {
    fs.appendFileSync(outPath, `\n\n### 再実行メモ ${runStamp}\n\n${summary}\n`);
  } else {
    fs.writeFileSync(outPath, md);
  }

  quota.last_stop_reason = stopReason;
  quota.last_run_at = runStamp;
  quota.last_run_summary = summary;
  writeJson(quotaPath, quota);

  const discordMsg = [
    stopReason ? "⚠️" : "✅",
    `ow-youtube-coaching-research ${batchDate}`,
    summary,
    `file: candidates/${outName}`,
  ].join("\n");
  await notifyDiscord(process.env.DISCORD_WEBHOOK_URL, discordMsg);
  console.log(summary);
  console.log(`wrote ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
