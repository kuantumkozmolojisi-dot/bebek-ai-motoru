# Bebek AI Motoru

Kendi bilgi havuzunu ve metin işleme algoritmalarını geliştiren deneysel proje. Harici üretken yapay zekâ API'si kullanılmaz; veri kaynağı Türkçe Vikipedi'nin açık API'sidir.

## Araştırma hattı
1. Konu kuyruğa girer (elle veya otonom keşifle).
2. Keşif: havuzdaki sayfaların bağlantıları + rastgele uzun maddeler (`src/lib/research/engine.ts`).
3. Sayfanın tam metni alınır, parçalanır ve `research_complete` ile tek işlemde kaydedilir.
4. Tekrar engelleme: konu anahtarı, sayfa kimliği (`wiki_pages`) ve içerik parmak izi.
5. Klasörler: `topics.category` / `topics.topic`; bir parça `topic_chunks` ile birden çok konuda görünebilir.

## Zamanlama
`vercel.json` her gün 03:00 UTC'de `/api/otonom-arastirma/cron` yolunu çağırır (yalnızca Production). Hobby planında günde bir kez çalışır.

## Ortam değişkenleri
`.env.example` dosyasına bak. Yönetim işlemleri `ADMIN_PASSWORD` ile korunur.

## Veritabanı
`supabase/migrations` altındaki dosyalar sırayla uygulanır.

## Geliştirme
```bash
npm install
cp .env.example .env.local
npm run dev
```
