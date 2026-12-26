import gelNudePearlImg from '../assets/images/nail_gel_nude_pearl_1797847072701.webp';
import frenchMicroGoldImg from '../assets/images/nail_french_micro_gold_1797847072424.webp';
import spaPedicureNudeImg from '../assets/images/nail_spa_pedicure_nude_1797847072216.webp';
import almondExtensionBlushImg from '../assets/images/nail_almond_extension_blush_1797847074985.webp';
import burgundyVelvetGelImg from '../assets/images/nail_burgundy_velvet_gel_1797847073241.webp';
import minimalFloralArtImg from '../assets/images/nail_minimal_floral_art_1797847073487.webp';
import classicNaturalManicureImg from '../assets/images/nail_classic_natural_manicure_1797851142754.webp';
import builderStrengtheningImg from '../assets/images/nail_builder_strengthening_correction_1797851141714.webp';
import { PublicPortfolioItem, PublicPost } from '../types';
import { convertExternalImageUrl } from '../utils/cmsUtils';

export const HERO_STUDIO_IMAGE_URL = gelNudePearlImg;

export const SERVICE_DEFAULT_THUMBNAILS: Record<string, string> = {
  'srv-gel-removal': burgundyVelvetGelImg,
  'srv-pedicure-full': spaPedicureNudeImg,
  'srv-classic-manicure': classicNaturalManicureImg,
  'srv-extensions': almondExtensionBlushImg,
  'srv-correction': builderStrengtheningImg,
  'srv-design': frenchMicroGoldImg,
};

export function getDefaultServiceThumbnail(serviceId?: string, serviceName?: string): string {
  if (serviceId && SERVICE_DEFAULT_THUMBNAILS[serviceId]) {
    return SERVICE_DEFAULT_THUMBNAILS[serviceId];
  }
  const lower = String(serviceName || '').toLowerCase();
  if (lower.includes('პედიკურ')) return spaPedicureNudeImg;
  if (lower.includes('კლასიკურ')) return classicNaturalManicureImg;
  if (lower.includes('დაგრძელებ')) return almondExtensionBlushImg;
  if (lower.includes('კორექცი') || lower.includes('გამაგრებ')) return builderStrengtheningImg;
  if (lower.includes('ფრენჩ') || lower.includes('დიზაინ')) return frenchMicroGoldImg;
  if (lower.includes('გელ-ლაქ') || lower.includes('მოხსნა')) return burgundyVelvetGelImg;
  return gelNudePearlImg;
}

export function resolveServiceThumbnail(service: {
  id?: string;
  name?: string;
  imageUrl?: string;
}): string {
  const raw = String(service.imageUrl || '').trim();
  if (raw) {
    const converted = convertExternalImageUrl(raw);
    if (converted.ok && converted.url) {
      return converted.url;
    }
  }
  return getDefaultServiceThumbnail(service.id, service.name);
}

export const SERVICE_DEFAULT_DESCRIPTIONS: Record<string, string> = {
  'srv-gel-removal': 'ძველი საფარის უსაფრთხო მოხსნა, ფორმის მიცემა და მდგრადი გელ-ლაქი.',
  'srv-pedicure-full': 'სრული აპარატურული დამუშავება, ქუსლის მოვლა და სურვილისამებრ საფარი.',
  'srv-classic-manicure': 'ნუნების ნაზი დამუშავება, ფრჩხილის ფორმირება და ბუნებრივი მოვლა.',
  'srv-extensions': 'მყარი არქიტექტურული დაგრძელება სასურველი სიგრძითა და ფორმით.',
  'srv-correction': 'ფრჩხილის გამაგრება ბილდერ-გელით და ფორმის ზუსტი კორექცია.',
  'srv-design': 'ფრენჩი, ომბრე ან მინიმალისტური ხელით შესრულებული დეკორი.',
};

export function resolveServiceDescription(service: {
  id?: string;
  name?: string;
  description?: string;
}): string {
  const custom = String(service.description || '').trim();
  if (custom) return custom;
  if (service.id && SERVICE_DEFAULT_DESCRIPTIONS[service.id]) {
    return SERVICE_DEFAULT_DESCRIPTIONS[service.id];
  }
  const lower = String(service.name || '').toLowerCase();
  if (lower.includes('პედიკურ')) return SERVICE_DEFAULT_DESCRIPTIONS['srv-pedicure-full'];
  if (lower.includes('კლასიკურ')) return SERVICE_DEFAULT_DESCRIPTIONS['srv-classic-manicure'];
  if (lower.includes('დაგრძელებ')) return SERVICE_DEFAULT_DESCRIPTIONS['srv-extensions'];
  if (lower.includes('კორექცი') || lower.includes('გამაგრებ')) {
    return SERVICE_DEFAULT_DESCRIPTIONS['srv-correction'];
  }
  if (lower.includes('ფრენჩ') || lower.includes('დიზაინ')) {
    return SERVICE_DEFAULT_DESCRIPTIONS['srv-design'];
  }
  if (lower.includes('გელ-ლაქ') || lower.includes('მოხსნა')) {
    return SERVICE_DEFAULT_DESCRIPTIONS['srv-gel-removal'];
  }
  return 'სტერილური ინსტრუმენტებით შესრულებული პროფესიონალური პროცედურა სახლში ვიზიტით.';
}

export function createStarterPortfolioItems(): PublicPortfolioItem[] {
  return [
    {
      id: 'sample-work-1',
      title: 'რძისფერი ვარდისფერი გელ-ლაქი',
      category: 'gel_polish',
      description: 'ბუნებრივი ბზინვარება და ნუდ ელფერი — იდეალური ყოველდღიური ელეგანტურობისთვის.',
      imageUrl: gelNudePearlImg,
      isSample: true,
      sortOrder: 1,
      createdAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'sample-work-2',
      title: 'მიკრო ფრენჩი ოქროსფერი აქცენტით',
      category: 'french_design',
      description: 'თხელი კლასიკური თეთრი ხაზი და შამპანურისფერი ოქროს დეტალი სუფთა ფუძეზე.',
      imageUrl: frenchMicroGoldImg,
      isSample: true,
      sortOrder: 2,
      createdAt: '2026-12-02T10:00:00.000Z',
    },
    {
      id: 'sample-work-3',
      title: 'სპა პედიკური თბილ ნუდ ტონში',
      category: 'pedicure',
      description: 'სრული აპარატურული დამუშავება და მდგრადი ტერაკოტა-ნუდ საფარი გამოძახებით.',
      imageUrl: spaPedicureNudeImg,
      isSample: true,
      sortOrder: 3,
      createdAt: '2026-12-03T10:00:00.000Z',
    },
    {
      id: 'sample-work-4',
      title: 'ნუშისებრი დაგრძელება ბეიბი-ბუმერით',
      category: 'extension',
      description: 'მყარი და მსუბუქი არქიტექტურული დაგრძელება რბილი ომბრე გადასვლით.',
      imageUrl: almondExtensionBlushImg,
      isSample: true,
      sortOrder: 4,
      createdAt: '2026-12-04T10:00:00.000Z',
    },
    {
      id: 'sample-work-5',
      title: 'ღრმა ბორდოსფერი გელ-ლაქი',
      category: 'gel_polish',
      description: 'კლასიკური ღვინისფერი საფარი მოკლე კვადრატულ-ოვალურ ფორმაზე.',
      imageUrl: burgundyVelvetGelImg,
      isSample: true,
      sortOrder: 5,
      createdAt: '2026-12-05T10:00:00.000Z',
    },
    {
      id: 'sample-work-6',
      title: 'მინიმალისტური ბოტანიკური დიზაინი',
      category: 'french_design',
      description: 'ხელით შესრულებული ნაზი თეთრი ხაზები რძისფერ ნახევრადგამჭვირვალე ფონზე.',
      imageUrl: minimalFloralArtImg,
      isSample: true,
      sortOrder: 6,
      createdAt: '2026-12-06T10:00:00.000Z',
    },
  ];
}

export function createStarterPublicPosts(): PublicPost[] {
  return [
    {
      id: 'starter-post-1',
      title: 'გამოძახებით მომსახურება თბილისსა და შემოგარენში',
      body: 'სტერილური ხელსაწყოები, პრემიუმ მასალები და კომფორტული ვიზიტი პირდაპირ თქვენს სახლში. წინასწარი ჩაწერა უკვე შესაძლებელია ონლაინ — აირჩიეთ სასურველი დღე და დრო ერთ წუთში.',
      imageUrl: gelNudePearlImg,
      published: true,
      authorName: 'ეკო',
      createdAt: '2026-12-10T09:00:00.000Z',
      updatedAt: '2026-12-10T09:00:00.000Z',
    },
    {
      id: 'starter-post-2',
      title: 'წინასაახალწლო ჩაწერები გახსნილია',
      body: 'დეკემბრის მეორე ნახევარში ადგილები სწრაფად ივსება. თუ ჯერ ზუსტ საათზე ან დიზაინზე არ ჩამოყალიბებულხართ, შეგიძლიათ აირჩიოთ დღე და დეტალები მოგვიანებით დავაზუსტოთ.',
      imageUrl: frenchMicroGoldImg,
      published: true,
      authorName: 'ეკო',
      createdAt: '2026-12-14T11:30:00.000Z',
      updatedAt: '2026-12-14T11:30:00.000Z',
    },
  ];
}
