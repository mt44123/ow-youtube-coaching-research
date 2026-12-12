const YT_BASE = "https://www.googleapis.com/youtube/v3";

export class QuotaExceededError extends Error {
  constructor(message, detail) {
    super(message);
    this.name = "QuotaExceededError";
    this.detail = detail;
  }
}

export class YoutubeClient {
  /**
   * @param {string} apiKey
   * @param {{ onSearch?: () => void, onOther?: (units: number) => void }} hooks
   */
  constructor(apiKey, hooks = {}) {
    if (!apiKey) throw new Error("YOUTUBE_API_KEY is required");
    this.apiKey = apiKey;
    this.hooks = hooks;
  }

  /**
   * @param {string} path
   * @param {Record<string, string|number|undefined>} params
   * @param {"search"|"other"} bucket
   * @param {number} otherUnits
   */
  async get(path, params, bucket, otherUnits = 1) {
    const url = new URL(`${YT_BASE}/${path}`);
    url.searchParams.set("key", this.apiKey);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    }

    const res = await fetch(url);
    const body = await res.json().catch(() => ({}));

    if (!res.ok) {
      const reason = body?.error?.errors?.[0]?.reason || body?.error?.message || res.statusText;
      if (
        res.status === 403 &&
        /quota|dailyLimitExceeded|rateLimitExceeded|userRateLimitExceeded/i.test(String(reason))
      ) {
        throw new QuotaExceededError(`YouTube quota: ${reason}`, body);
      }
      throw new Error(`YouTube API ${path} failed: ${res.status} ${reason}`);
    }

    if (bucket === "search") this.hooks.onSearch?.();
    else this.hooks.onOther?.(otherUnits);

    return body;
  }

  /**
   * @param {string} q
   * @param {{ type?: string, maxResults?: number, relevanceLanguage?: string }} opts
   */
  search(q, opts = {}) {
    return this.get(
      "search",
      {
        part: "snippet",
        q,
        type: opts.type || "video,playlist",
        maxResults: opts.maxResults ?? 8,
        relevanceLanguage: opts.relevanceLanguage,
        safeSearch: "moderate",
      },
      "search"
    );
  }

  /** @param {string[]} ids */
  videosList(ids) {
    if (!ids.length) return Promise.resolve({ items: [] });
    return this.get(
      "videos",
      {
        part: "snippet,contentDetails,statistics",
        id: ids.slice(0, 50).join(","),
      },
      "other",
      1
    );
  }

  /** @param {string[]} ids */
  playlistsList(ids) {
    if (!ids.length) return Promise.resolve({ items: [] });
    return this.get(
      "playlists",
      {
        part: "snippet,contentDetails",
        id: ids.slice(0, 50).join(","),
      },
      "other",
      1
    );
  }
}

/** Map catalog language code to YouTube relevanceLanguage when useful. */
export function relevanceLanguageFor(lang) {
  const map = {
    ja: "ja",
    en: "en",
    ko: "ko",
    "zh-Hans": "zh-Hans",
    "zh-Hant": "zh-Hant",
    es: "es",
    pt: "pt",
    ru: "ru",
    fr: "fr",
    de: "de",
  };
  return map[lang];
}
