export interface ParsedReleaseNotes {
  added: string[];
  changed: string[];
  fixed: string[];
  uncategorized: string[];
  technicalLinks: string[];
}

export interface ReleaseEntry {
  version: string;
  tagName: string;
  name: string;
  publishedAt: string;
  body: string;
  parsed: ParsedReleaseNotes;
  htmlUrl?: string;
  apkDownloadUrl?: string;
  otaBundleUrl?: string | null;
  otaChecksum?: string | null;
  source: 'github' | 'local';
}

type CategoryKey = 'added' | 'changed' | 'fixed';

const TECHNICAL_ARTIFACT_REGEX =
  /(\bdist\.zip\b|\.apk\b|@capgo\/capacitor-updater|ota web bundle|android apk:|sha-?256|checksum|full changelog:\s*https?:\/\/)/i;

const GITHUB_AUTO_NOISE_REGEX =
  /^(?:what'?s\s+changed|new\s+contributors|full\s+changelog)\b|made\s+their\s+first\s+contribution\s+in\b/i;

const ADDED_HEADING_REGEX =
  /^(?:✨|🎉|🚀|\+)?\s*(?:ახალი(?:\s+ფუნქციები)?|დაემატა|სიახლე(?:ები)?|added|new(?:\s+features?)?|features?|feat)(?=$|[\s:–—\-.,!(])/iu;

const CHANGED_HEADING_REGEX =
  /^(?:🔄|⚡|🔧|🎨|\*)?\s*(?:შეიცვალა|გაუმჯობესდა|ცვლილებები(?:\s+და\s+გაუმჯობესებები)?|გაუმჯობესებები|განახლდა|changed|changes|improved|improvements|updated|updates|enhancements?|refactor|perf)(?=$|[\s:–—\-.,!(])/iu;

const FIXED_HEADING_REGEX =
  /^(?:🐛|🛠️|🩹|🐞)?\s*(?:გასწორდა|გასწორებული(?:\s+ხარვეზები|\s+ბაგები)?|ბაგი|ბაგები|ხარვეზები|fixed|fixes|bug\s*fixes?|bugs?|fix|hotfix)(?=$|[\s:–—\-.,!(])/iu;

const INLINE_ADDED_REGEX =
  /^(?:✨\s*|(?:feat|feature|new|added|ახალი|დაემატა)(?:\([^)]+\))?\s*[:\-–—]\s*)/i;

const INLINE_CHANGED_REGEX =
  /^(?:🔄\s*|(?:changed|improved|updated|change|refactor|perf|შეიცვალა|გაუმჯობესდა|ცვლილება)(?:\([^)]+\))?\s*[:\-–—]\s*)/i;

const INLINE_FIXED_REGEX =
  /^(?:🐛\s*|(?:fix|fixed|bug|bugfix|hotfix|გასწორდა|ბაგი|ხარვეზი)(?:\([^)]+\))?\s*[:\-–—]\s*)/i;

const HAS_GEORGIAN_REGEX = /[\u10A0-\u10FF]/;

// Matches standalone "EkoNail" / "EkoNails" (including Georgian suffixes like "EkoNails-ის"),
// while strictly skipping URLs, domains, repo slugs, and paths (e.g. ekonails-app.onrender.com, sarkmmg/ekonails).
const BRAND_LATIN_SAFE_REGEX =
  /(?<![a-zA-Z0-9_./:-])ekonails?(?![a-zA-Z0-9_./]|-[a-zA-Z0-9_])/gi;

function replaceBrandNameSafely(text: string): string {
  return text.replace(BRAND_LATIN_SAFE_REGEX, 'ეკოNail');
}

function stripMarkdownDecorators(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+by\s+@[a-zA-Z0-9_-]+\s+in\s+https?:\/\/\S+/gi, '')
    .replace(/\s+in\s+https?:\/\/\S+/gi, '')
    .replace(/\s*\(#\d+\)\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes any release title so `EkoNails` / `EkoNail` is always rendered as `ეკოNail`
 * and every version title stays clean and branded in Georgian.
 */
export function normalizeReleaseTitle(
  rawName: string | null | undefined,
  version: string
): string {
  const cleanVer = normalizeVersion(version);
  const trimmed = String(rawName || '').trim();
  if (!trimmed) {
    return `ეკოNail v${cleanVer}`;
  }

  let normalized = replaceBrandNameSafely(trimmed);

  // If title is only a bare version/tag like "v1.0.35" or "Release v1.0.35", brand it as "ეკოNail v1.0.35"
  if (/^(?:release\s+)?v?\d+\.\d+(?:\.\d+)?$/i.test(normalized)) {
    return `ეკოNail v${cleanVer}`;
  }

  // Strip English boilerplate like "Release - "
  normalized = normalized.replace(/^release\s*[:\-–—]?\s*/i, '').trim();

  // If the remaining title has no Georgian characters at all (e.g. purely English GitHub title), fallback cleanly
  if (!HAS_GEORGIAN_REGEX.test(normalized)) {
    return `ეკოNail v${cleanVer}`;
  }

  return normalized;
}

/**
 * Converts English or technical GitHub commit notes (e.g. `Update android-release.yml`,
 * `Add files via upload`, `Rename ...`, `Merge pull request ...`) into natural Georgian,
 * while preserving authentic Georgian notes and normalizing standalone `EkoNails` → `ეკოNail`
 * without ever mangling URLs, domains, repo names, or file paths.
 */
export function humanizeReleaseLineToGeorgian(line: string): string {
  const stripped = stripMarkdownDecorators(line).trim();
  if (!stripped) return '';

  // Check Georgian presence BEFORE brand normalization so English lines containing
  // "EkoNails" are not misclassified as Georgian after brand replacement.
  if (HAS_GEORGIAN_REGEX.test(stripped)) {
    return replaceBrandNameSafely(stripped);
  }

  const lower = stripped.toLowerCase();

  // CI / workflow / build / Android release pipeline commits
  if (
    /android-release\.yml|\.ya?ml\b|\bworkflow\b|\bgithub\s*actions\b|\bgradle\b|\bcapacitor\b|\bapk\b|\bota\b|\bci\b|\bbuild\b|\brelease\b/.test(
      lower
    )
  ) {
    return 'აპლიკაციის აწყობისა და განახლების სისტემის გაუმჯობესება';
  }

  // Bug fixes / stability patches
  if (/\b(?:fix(?:es|ed)?|bug(?:fix)?|hotfix|crash|error|issue|patch|repair|resolve[ds]?)\b/.test(lower)) {
    return 'ხარვეზების გასწორება და სტაბილურობის გაუმჯობესება';
  }

  // UI / visual / theme / responsive updates
  if (
    /\b(?:ui|ux|css|tailwind|theme|dark\s*mode|light\s*mode|design|layout|style|styling|icon|favicon|responsive|modal|dropdown|card|grid)\b/.test(
      lower
    )
  ) {
    return 'დიზაინისა და ვიზუალური ინტერფეისის განახლება';
  }

  // Performance & caching optimizations
  if (/\b(?:perf|performance|optimiz\w*|cache|faster|speed)\b/.test(lower)) {
    return 'აპლიკაციის სისწრაფისა და წარმადობის ოპტიმიზაცია';
  }

  // Security, auth, Firestore/Firebase sync
  if (/\b(?:auth|login|security|firestore|firebase|rules|sync|oauth)\b/.test(lower)) {
    return 'უსაფრთხოებისა და მონაცემთა სინქრონიზაციის გაუმჯობესება';
  }

  // Generic technical commits ("Add files via upload", "Rename ...", "Create ...", "Delete ...", "Merge ...", etc.)
  return 'აპლიკაციის ოპტიმიზაცია და ვიზუალური განახლება';
}

function pushUnique(target: string[], value: string): void {
  if (!value) return;
  if (!target.includes(value)) {
    target.push(value);
  }
}

function detectHeadingCategory(line: string): CategoryKey | null {
  const cleaned = line
    .replace(/^#{1,6}\s*/, '')
    .replace(/^\*\*|\*\*$/g, '')
    .replace(/:$/, '')
    .trim();

  if (!cleaned) return null;
  if (ADDED_HEADING_REGEX.test(cleaned)) return 'added';
  if (CHANGED_HEADING_REGEX.test(cleaned)) return 'changed';
  if (FIXED_HEADING_REGEX.test(cleaned)) return 'fixed';
  return null;
}

function isHeadingLine(rawLine: string): boolean {
  const trimmed = rawLine.trim();
  if (/^#{1,6}\s+/.test(trimmed)) return true;
  if (/^\*\*[^*]+\*\*:?$/.test(trimmed)) return true;
  if (
    !/^[-*•]\s+/.test(trimmed) &&
    !/^\d+\.\s+/.test(trimmed) &&
    trimmed.length <= 64 &&
    detectHeadingCategory(trimmed) !== null &&
    !trimmed.includes('. ')
  ) {
    return true;
  }
  return false;
}

/**
 * Parse a GitHub release markdown body (Georgian or English) into structured categories:
 * added (✨), changed (🔄), fixed (🐛), or uncategorized bullets, while separating technical file links
 * and translating technical English commit lines into clean Georgian.
 */
export function parseReleaseNotes(body: string | null | undefined): ParsedReleaseNotes {
  const result: ParsedReleaseNotes = {
    added: [],
    changed: [],
    fixed: [],
    uncategorized: [],
    technicalLinks: [],
  };

  if (!body || !body.trim()) return result;

  const lines = body.replace(/\r\n/g, '\n').split('\n');
  let activeCategory: CategoryKey | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^[-*_]{3,}$/.test(trimmed)) continue;

    // Skip top-level release title headings like "## EkoNails v2.4.2" or "## ეკოNail v1.0.35"
    if (/^#{1,2}\s+(?:ekonails?|ეკოnail)\b/i.test(trimmed)) {
      continue;
    }

    // Separate technical download / bundle links (dist.zip, .apk, etc.)
    if (TECHNICAL_ARTIFACT_REGEX.test(trimmed)) {
      const cleanedTech = stripMarkdownDecorators(trimmed.replace(/^[-*•]\s+/, ''));
      if (cleanedTech) result.technicalLinks.push(cleanedTech);
      continue;
    }

    // Skip GitHub auto-generated contributor / section noise
    const headingStripped = trimmed.replace(/^#{1,6}\s*/, '').replace(/^[-*•]\s+/, '').trim();
    if (GITHUB_AUTO_NOISE_REGEX.test(headingStripped)) {
      continue;
    }

    // Detect category section headings
    if (isHeadingLine(trimmed)) {
      const headingCat = detectHeadingCategory(trimmed);
      if (headingCat) {
        activeCategory = headingCat;
        continue;
      }
      // Unknown markdown heading resets active category
      if (/^#{1,6}\s+/.test(trimmed)) {
        activeCategory = null;
        continue;
      }
    }

    // Strip bullet / numbered prefixes
    let itemText = trimmed.replace(/^[-*•]\s+/, '').replace(/^\d+\.\s+/, '').trim();
    if (!itemText) continue;

    // Check for inline category prefix even without a section heading
    let targetCategory: CategoryKey | null = activeCategory;
    if (INLINE_ADDED_REGEX.test(itemText)) {
      targetCategory = 'added';
      itemText = itemText.replace(INLINE_ADDED_REGEX, '').trim();
    } else if (INLINE_CHANGED_REGEX.test(itemText)) {
      targetCategory = 'changed';
      itemText = itemText.replace(INLINE_CHANGED_REGEX, '').trim();
    } else if (INLINE_FIXED_REGEX.test(itemText)) {
      targetCategory = 'fixed';
      itemText = itemText.replace(INLINE_FIXED_REGEX, '').trim();
    }

    const localizedItem = humanizeReleaseLineToGeorgian(itemText);
    if (!localizedItem) continue;

    if (targetCategory === 'added') {
      pushUnique(result.added, localizedItem);
    } else if (targetCategory === 'changed') {
      pushUnique(result.changed, localizedItem);
    } else if (targetCategory === 'fixed') {
      pushUnique(result.fixed, localizedItem);
    } else {
      pushUnique(result.uncategorized, localizedItem);
    }
  }

  return result;
}

export function hasAnyReleaseNotes(parsed: ParsedReleaseNotes): boolean {
  return (
    parsed.added.length > 0 ||
    parsed.changed.length > 0 ||
    parsed.fixed.length > 0 ||
    parsed.uncategorized.length > 0
  );
}

const GEORGIAN_MONTHS_LONG = [
  'იანვარი',
  'თებერვალი',
  'მარტი',
  'აპრილი',
  'მაისი',
  'ივნისი',
  'ივლისი',
  'აგვისტო',
  'სექტემბერი',
  'ოქტომბერი',
  'ნოემბერი',
  'დეკემბერი',
];

export function formatGeorgianReleaseDate(isoDate: string): string {
  if (!isoDate) return '';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  const day = d.getDate();
  const month = GEORGIAN_MONTHS_LONG[d.getMonth()] || '';
  const year = d.getFullYear();
  return `${day} ${month}, ${year}`;
}

export function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/i, '');
}
