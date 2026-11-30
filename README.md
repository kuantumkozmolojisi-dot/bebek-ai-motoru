# Bebek AI Motoru

Kendi bilgi havuzunu ve kendi metin işleme algoritmalarını geliştirmeyi hedefleyen deneysel bir yapay zekâ projesi.

## Teknoloji
- Next.js App Router + TypeScript
- Tailwind CSS
- Supabase PostgreSQL + RLS
- PWA temel çevrimdışı ekranı

## Harici AI politikası
OpenAI, Anthropic, Gemini veya başka bir harici üretken yapay zekâ API'si kullanılmayacaktır. Bilgi bulma ve metin üretimi TF-IDF, n-gram, Markov zinciri ve benzeri kendi algoritmalarımızla geliştirilecektir.

## Veri Avcısı
`/api/veri-avcisi` Türkçe Vikipedi API'sinde arama yapar, sayfa metinlerini temizler, yaklaşık 3.500 karakterlik örtüşmeli parçalara böler ve Supabase'deki `public.bilgiler` tablosuna kaydeder. Bir aramada en fazla 5 sayfa ve 20 parça işlenir.

## Supabase
Yeni ve izole Supabase projesinde `0001_create_bilgiler` ve `0002_wikipedia_ingestion_rpc` migration'ları uygulanmıştır. RLS açık kalır; yazma işlemi yalnızca Türkçe Vikipedi kaynaklarını kabul eden sınırlı RPC fonksiyonundan geçer.

## Güvenlik notu
Bu ilk sürümde halka açık arama uç noktası için kalıcı, dağıtık hız sınırlaması henüz eklenmemiştir. Gerçek geniş ölçekli kullanımdan önce kimlik doğrulama ve rate limiting eklenmelidir.

## Geliştirme
```bash
npm install
cp .env.example .env.local
npm run dev
```
