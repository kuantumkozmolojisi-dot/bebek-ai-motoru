# Net Takibi

TYT paragraf çalışmalarını hızlıca kaydetmek, süre/net performansını izlemek ve çalışmalarını cihazlar arasında eşitlemek için hazırlanmış mobil uyumlu bir PWA.

## Özellikler

- Tarih, kaynak/set, toplam soru, doğru, yanlış ve çözüm süresi kaydı
- Boş soru sayısı ve netin otomatik hesaplanması
- Kronometre, günlük hedef, çalışma serisi ve 28 günlük yoğunluk haritası
- 7/30 gün ve tüm zamanlar için performans analizi
- Paragraf soru türüne göre çalışma kaydı ve zayıf alan analizi
- Kayıt arama, düzenleme, silme, CSV ve JSON yedekleme
- PWA: ana ekrana yükleme ve daha önce açılmış uygulama kabuğunu çevrimdışı kullanma
- İsteğe bağlı Supabase Auth ve kullanıcıya özel bulut yedekleme

## Supabase kurulumu

1. Supabase projesinde SQL Editor'ü aç ve `supabase/migrations/20261231080000_paragraph_tracker_data.sql` dosyasının içeriğini çalıştır.
2. Supabase **Authentication → Providers → Email** bölümünde e-posta/şifre girişini etkinleştir. E-posta doğrulaması davranışı proje Auth ayarlarına bağlıdır.
3. Vercel projesine şu ortam değişkenlerini ekle; Preview ve Production ortamlarında etkinleştir:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
4. Vercel'de yeniden dağıtım yap. Uygulamada hesap oluştur veya giriş yap.

İlk girişte bu tarayıcıdaki eski kayıtlar bulut hesabına aktarılır; sonraki kayıtlar Supabase ile eşitlenir. İnternet yokken kayıtlar cihazda tutulmaya devam eder ve bağlantı geri geldiğinde eşitleme yeniden denenir.

### Güvenlik

- Tarayıcıda yalnızca Supabase publishable key kullanılır.
- `service_role` veya `sb_secret_...` anahtarı istemciye ya da Git deposuna eklenmez.
- `paragraph_tracker_data` tablosunda RLS etkin ve her kullanıcı yalnızca `auth.uid()` ile eşleşen kendi satırına erişebilir.

## Geliştirme

`npm install`

`npm run dev`

## Yayın

Vercel, Next.js uygulamasını otomatik algılar. Üretim derlemesi `npm run build` ile yapılır.
