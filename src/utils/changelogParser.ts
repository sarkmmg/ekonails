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

function stripMarkdownDecorators(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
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
 * added (✨), changed (🔄), fixed (🐛), or uncategorized bullets, while separating technical file links.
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

    // Skip top-level release title headings like "## EkoNails v2.4.2"
    if (/^#{1,2}\s+ekonails\b/i.test(trimmed)) {
      continue;
    }

    // Separate technical download / bundle links (dist.zip, .apk, etc.)
    if (TECHNICAL_ARTIFACT_REGEX.test(trimmed)) {
      const cleanedTech = stripMarkdownDecorators(trimmed.replace(/^[-*•]\s+/, ''));
      if (cleanedTech) result.technicalLinks.push(cleanedTech);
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

    const cleanedItem = stripMarkdownDecorators(itemText);
    if (!cleanedItem) continue;

    if (targetCategory === 'added') {
      result.added.push(cleanedItem);
    } else if (targetCategory === 'changed') {
      result.changed.push(cleanedItem);
    } else if (targetCategory === 'fixed') {
      result.fixed.push(cleanedItem);
    } else {
      result.uncategorized.push(cleanedItem);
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
