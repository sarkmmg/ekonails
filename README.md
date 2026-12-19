# EkoNails — ეკო • პედიკური და მანიკური გამოძახებით

მობილური პედიკურისა და მანიკურის სპეციალისტის სრული სამუშაო აპლიკაცია თბილისისა და საქართველოს ყველა რეგიონისთვის (React + TypeScript + Tailwind CSS + Express + Capacitor Android).

A complete mobile-first scheduling, routing, client CRM, AI notes importer, and profit analytics app for on-call pedicure & nail specialists operating across Tbilisi and all regions of Georgia.

---

## ძირითადი ფუნქციები / Key Features

- **100% ქართული ინტერფეისი (`src/locales/ka.ts`)** — ღია და მუქი თემა (`localStorage`-ში შენახვით), `Noto Sans Georgian` ტიპოგრაფია, ლარი (`₾`), `კმ`, `ლ`, `წთ`, `სთ`.
- **დღის განრიგი და ინტერაქტიული ჭკვიანი ჩასმის შემმოწმებელი** — წინა და მომდევნო კლიენტთან ორმხრივი შეთავსების შემოწმება, მგზავრობის დრო + მომზადების ბუფერი, ერთი დაჭერით გადაწევა და ჯაჭვური გადაწევის აღმოჩენა (Cascade Detection).
- **საქართველოს მასშტაბით ლოკაციის ძიება და მარშრუტები** — 32+ ქალაქი/დაბა, 40+ თბილისის უბანი და ქუჩების ცოცხალი ძიება (Google Places API (New) + Routes API სერვერული პროქსით და სრული ოფლაინ ბაზით).
- **ტრანსპორტის და წმინდა მოგების ანალიტიკა** — მანქანა (წვა, საწვავის ფასი, საათობრივი პარკინგი `Math.ceil(წთ/60) × ტარიფი`), ტაქსი (Yandex/Bolt), საზოგადოებრივი ტრანსპორტი (1.45× დროის ფაქტორი).
- **AI ჭკვიანი ჩანაწერების იმპორტი** — Gemini API-ით არაფორმალური ქართული/რუსული/ინგლისური ჩანაწერების სტრუქტურირებული დამუშავება და დუბლიკატების შემოწმება.
- **Firebase Auth + Cloud Firestore (ოფლაინ ქეშით)** და **Google Calendar სინქრონიზაცია** (30 წუთით ადრე შეხსენებებით).
- **Android APK + OTA განახლებები** — Capacitor კონფიგურაცია და GitHub Actions ავტომატური რელიზები.

---

## ლოკალური გაშვება / Local Development

```bash
npm install
npm run dev
```

ტესტების და ბილდის შემოწმება:

```bash
npx tsx --test src/utils/scheduling.test.ts
npm run lint
npm run build
```

---

## გარემოს ცვლადები / Environment Variables

შექმენით `.env` ფაილი `.env.example`-ის მიხედვით:

| ცვლადი / Variable | დანიშნულება / Purpose |
|---|---|
| `GEMINI_API_KEY` | სერვერული Gemini API გასაღები AI ჩანაწერების იმპორტისთვის (`/api/parse-notes`). |
| `GOOGLE_MAPS_API_KEY` ან `VITE_GOOGLE_MAPS_API_KEY` | Google Maps Platform გასაღები Places API (New) და Routes API-სთვის. |
| `VITE_GITHUB_REPO` | GitHub რეპოზიტორია (`owner/repo`) OTA/APK განახლებების შესამოწმებლად. |
| `VITE_APP_VERSION` | მიმდინარე აპლიკაციის ვერსია (მაგ. `2.4.1`). |
| `VITE_GOOGLE_OAUTH_CLIENT_ID` | Google OAuth Client ID (Android Capacitor Google Auth-ისთვის). |

---

## 1. Firebase და Cloud Firestore კონფიგურაცია

1. Firebase Console-ში შექმენით/აირჩიეთ პროექტი და ჩართეთ:
   - **Authentication → Sign-in method → Google**
   - **Cloud Firestore** (ოფლაინ IndexedDB persistence უკვე ჩართულია `src/services/firebase.ts`-ში).
2. აპლიკაცია იყენებს `firebase-applet-config.json`-ს ვებ კონფიგურაციისთვის. თუ კონფიგურაცია არ არის მითითებული, აპი ავტომატურად მუშაობს `localStorage` რეჟიმში რეალისტური ქართული სატესტო მონაცემებით.
3. უსაფრთხოების წესები ინახება `firestore.rules`-ში (თითოეული მომხმარებელი კითხულობს და წერს მხოლოდ საკუთარ `/users/{uid}/...` მონაცემებს).
4. **Android-ისთვის:** ჩამოტვირთეთ `google-services.json` (package name: `ge.ekonails.app`) და მოათავსეთ `android/app/google-services.json`-ში.

---

## 2. Google OAuth, Calendar და Android SHA-1

1. Google Cloud Console-ში ჩართეთ **Google Calendar API**.
2. OAuth Consent Screen-ში დაამატეთ scope: `https://www.googleapis.com/auth/calendar.events`.
3. **Android SHA-1 ანაბეჭდის მიღება** (release keystore-დან):

```bash
keytool -list -v -keystore release-keystore.jks -alias ekonails
```

4. დაამატეთ მიღებული **SHA-1** და **SHA-256** ანაბეჭდები Firebase Console → Project Settings → Your Android App (`ge.ekonails.app`)-ში და Google Cloud OAuth Android Client-ში.

---

## 3. Google Maps Platform (Places API New & Routes API)

1. Google Cloud Console-ში ჩართეთ:
   - **Places API (New)**
   - **Routes API**
2. რეკომენდებულია API გასაღების შეზღუდვა (API Key Restrictions) მხოლოდ ამ ორ API-ზე:
   https://console.cloud.google.com/google/maps-apis/credentials
3. ყველა მოთხოვნა იგზავნება სერვერული პროქსით (`/api/maps/autocomplete`, `/api/maps/route`), ხოლო ქსელის არარსებობისას აპლიკაცია ავტომატურად იყენებს ჩაშენებულ საქართველოს ლოკაციების ბაზას (`src/data/georgiaLocations.ts`).

---

## 4. Android Capacitor ბილდი და GitHub Actions Secrets

ლოკალურად Android პროექტის სინქრონიზაცია:

```bash
npm run build
npx cap add android
npx cap sync android
npx cap open android
```

ავტომატური APK და OTA (`dist.zip`) რელიზისთვის `.github/workflows/android-release.yml` საჭიროებს შემდეგ GitHub Repository Secrets-ს:

- `ANDROID_KEYSTORE_BASE64` — release `.jks` ფაილი base64 ფორმატში (`base64 -w 0 release-keystore.jks`)
- `ANDROID_KEYSTORE_PASSWORD` — Keystore პაროლი
- `ANDROID_KEY_ALIAS` — Key alias (მაგ. `ekonails`)
- `ANDROID_KEY_PASSWORD` — Key პაროლი
- `VITE_GOOGLE_MAPS_API_KEY` — Google Maps API გასაღები (სურვილისამებრ)
- `VITE_GOOGLE_OAUTH_CLIENT_ID` — Web/Server OAuth Client ID Android-ისთვის

ახალი რელიზის გასაშვებად დაამატეთ git tag:

```bash
git tag v2.4.2
git push origin v2.4.2
```
