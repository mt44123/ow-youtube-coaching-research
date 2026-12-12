/** Keyword-based exclusion / typing. No LLM. */

const EXCLUDE_STRONG = [
  /キル集/,
  /ハイライト(?!.*解説)/,
  /面白切り抜き/,
  /reaction\s*video/i,
  /\bhighlights?\b(?!.*coach)/i,
  /\bpog\s*montages?\b/i,
  /\bfunny\s*moments?\b/i,
  /パッチノート読み/,
  /patch\s*notes?\s*(read|reading|朗読)/i,
];

const EXCLUDE_SOFT = [
  /\bmontage\b/i,
  /\bclips?\b/i,
  /切り抜き/,
  /反応動画/,
];

const TYPE_RULES = [
  { type: "vod_review", re: /\bvod\b|レビュー|复盘|리뷰|análise|analyse|разбор|coach(ing)?\s*(vod|session)/i },
  { type: "fundamentals", re: /基礎|基本|fundamentals?|beginner|初心者|입문|기본개념|principiante|débutant|Anfänger/i },
  { type: "role_guide", re: /\btank\b|\bdps\b|\bsupport\b|ロール|タンク|サポート|딜러|メイン딜/i },
  { type: "map_guide", re: /マップ|map\s*guide|地図|맵\s*가이드/i },
  { type: "hero_guide", re: /ヒーロー|hero\s*guide|英雄|히어로|指南/i },
  { type: "coaching", re: /コーチング|coaching|코칭|教练|指導/i },
];

const LEVEL_RULES = [
  { level: "beginner", re: /初心者|beginner|입문|新手|principiante|débutant|Anfänger|bronze|silver/i },
  { level: "advanced", re: /上級|advanced|gm|grandmaster|top\s*500|プロ|pro\s*level/i },
  { level: "intermediate", re: /中級|intermediate|plat|diamond|マスター|master/i },
];

/**
 * @param {{ title?: string, description?: string }} meta
 * @returns {{ exclude: boolean, reason?: string, soft?: boolean }}
 */
export function shouldExclude(meta) {
  const text = `${meta.title || ""}\n${meta.description || ""}`;
  for (const re of EXCLUDE_STRONG) {
    if (re.test(text)) return { exclude: true, reason: `strong:${re}` };
  }
  for (const re of EXCLUDE_SOFT) {
    if (re.test(text) && !/(coach|講座|解説|guide|강의|教学|guía|guia)/i.test(text)) {
      return { exclude: true, reason: `soft:${re}`, soft: true };
    }
  }
  return { exclude: false };
}

/**
 * @param {{ title?: string, description?: string, intent?: string }} meta
 */
export function classifyEntry(meta) {
  const text = `${meta.title || ""}\n${meta.description || ""}`;
  let type = "other";
  for (const rule of TYPE_RULES) {
    if (rule.re.test(text)) {
      type = rule.type;
      break;
    }
  }
  if (type === "other" && meta.intent) {
    const map = {
      coaching: "coaching",
      guide: "hero_guide",
      fundamentals: "fundamentals",
      vod_review: "vod_review",
      playlist: "other",
      role_guide: "role_guide",
      map_guide: "map_guide",
      hero_guide: "hero_guide",
    };
    type = map[meta.intent] || "other";
  }

  let level = "mixed";
  for (const rule of LEVEL_RULES) {
    if (rule.re.test(text)) {
      level = rule.level;
      break;
    }
  }

  const confidence =
    type === "other" || !meta.title ? "low" : /(coach|講座|解説|guide|강의|教学|VOD|复盘)/i.test(text) ? "medium" : "low";

  const focus = (meta.title || "").slice(0, 120) || "unknown";
  const why =
    type === "other"
      ? "検索ヒット。学習意図はタイトル・概要からは弱め。人手確認推奨"
      : `ルール分類: ${type}。タイトル／概要からの候補（全視聴なし）`;

  const caveats =
    confidence === "low"
      ? "自動候補。質・更新・有料誘導は未確認"
      : "自動候補。パッチ依存・有料導線は未視聴確認";

  return { type, level, focus, confidence, why_include: why, caveats };
}
