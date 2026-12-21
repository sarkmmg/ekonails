import { ParsedNoteItem } from '../types';

/**
 * Strips markdown code fences (e.g. ```json ... ```) from Gemini output safely.
 */
export function stripJsonFences(rawText: string): string {
  return (rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

/**
 * Builds the Georgian system instruction for direct Gemini REST notes extraction.
 */
export function buildImporterSystemPrompt(todayIso: string, serviceCatalog: string[]): string {
  const catalogList = serviceCatalog.filter(Boolean).join(', ');
  return `შენ ხარ EkoNails-ის (მობილური მანიკურისა და პედიკურის სპეციალისტი საქართველოში) ჭკვიანი ასისტენტი.
ამოიღე მოწოდებული ქართული ტექსტიდან თითოეული მომხმარებლის ან ჩაწერის სტრუქტურირებული მონაცემები.
დღევანდელი თარიღია: ${todayIso}. თუ ტექსტში წერია "დღეს", "ხვალ" ან "ზეგ", გამოთვალე ზუსტი YYYY-MM-DD თარიღი ${todayIso}-დან.
თუ ქალაქი მითითებული არ არის, მაგრამ თბილისის უბანია (მაგ: საბურთალო, ვაკე, ვერა, გლდანი, დიღომი, ისანი, სამგორი), ჩაწერე ქალაქი "თბილისი".
არსებული სერვისების კატალოგი: ${catalogList}. შეძლებისდაგვარად შეუსაბამე სერვისების დასახელებები კატალოგს.
თუ მომხმარებელს აქვს კონკრეტული თარიღი, destination იყოს "schedule", წინააღმდეგ შემთხვევაში "districts".
დააბრუნე მხოლოდ ვალიდური JSON მასივი, სადაც თითოეულ ობიექტს აქვს ველები:
{
  "clientName": "მომხმარებლის სახელი და გვარი",
  "phone": "ტელეფონის ნომერი ან ცარიელი სტრიქონი",
  "city": "ქალაქი საქართველოში, ნაგულისხმევად თბილისი",
  "district": "უბანი ან ცარიელი სტრიქონი",
  "street": "ქუჩა და ნომერი",
  "apartment": "ბინა / სართული",
  "accessNotes": "სადარბაზო, კოდი, დამაფონი, პარკინგი",
  "nailNotes": "შენიშვნები ფრჩხილებზე ან სურვილებზე",
  "date": "YYYY-MM-DD ან ცარიელი სტრიქონი",
  "time": "HH:MM (24-საათიანი) ან ცარიელი სტრიქონი",
  "services": ["სერვისი 1"],
  "price": 0,
  "destination": "schedule ან districts"
}`;
}

/**
 * Parses Gemini's JSON text response (supporting fenced JSON, array, or `{ items: [...] }`)
 * into sanitized `ParsedNoteItem[]`.
 */
export function parseGeminiImporterItems(
  rawText: string,
  defaultServiceName: string,
  nowMs = Date.now()
): ParsedNoteItem[] {
  const cleaned = stripJsonFences(rawText);
  if (!cleaned) {
    throw new Error('AI-მ ცარიელი პასუხი დააბრუნა.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('AI პასუხის JSON ფორმატი დაზიანებულია.');
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
      ? (parsed as { items: unknown[] }).items
      : null;

  if (!list) {
    throw new Error('AI-მ არასწორი ფორმატის პასუხი დააბრუნა (მოსალოდნელი იყო სია).');
  }

  return list
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((it, idx) => {
      const dateVal = typeof it.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(it.date.trim())
        ? it.date.trim()
        : '';
      const timeVal = typeof it.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(it.time.trim())
        ? it.time.trim()
        : '';
      const servicesArr = Array.isArray(it.services)
        ? it.services.map((s) => String(s || '').trim()).filter(Boolean)
        : [];
      const priceNum =
        typeof it.price === 'number' && Number.isFinite(it.price) && it.price > 0
          ? Math.round(it.price)
          : null;

      return {
        id: `parsed-${nowMs}-${idx}`,
        clientName: String(it.clientName || '').trim() || 'უცნობი მომხმარებელი',
        phone: String(it.phone || '').trim(),
        city: String(it.city || '').trim() || 'თბილისი',
        district: String(it.district || '').trim(),
        street: String(it.street || '').trim(),
        apartment: String(it.apartment || '').trim(),
        accessNotes: String(it.accessNotes || '').trim(),
        nailNotes: String(it.nailNotes || '').trim(),
        date: dateVal,
        time: timeVal,
        services: servicesArr.length ? servicesArr : [defaultServiceName || 'გელ-ლაქი + მოხსნა'],
        price: priceNum,
        destination:
          it.destination === 'schedule' && dateVal && timeVal ? 'schedule' : 'districts',
        selected: true,
      };
    });
}
