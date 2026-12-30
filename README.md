# Paragraf Takip

TYT paragraf çalışmalarını hızlıca kaydetmek ve gelişimini takip etmek için hazırlanmış küçük, mobil uyumlu web uygulaması.

## Özellikler

- Tarih, toplam soru, doğru, yanlış ve çözüm süresi kaydı
- Boş soru sayısının otomatik hesaplanması
- Net formülü: doğru - yanlış / 4
- Kronometre ile süre tutma
- Toplam net, doğruluk oranı ve 30 soruya uyarlanmış ortalama süre
- Son 7 gün net grafiği
- Kayıt düzenleme, silme ve CSV dışa aktarma
- Kayıtları tarayıcıdaki localStorage alanında tutma

## Geliştirme

\`npm install\`
\`npm run dev\`

## Yayın

Vercel, Next.js projesini otomatik algılar. Üretim derlemesi \`npm run build\` komutuyla yapılır.

## Veri saklama

Bu sürümde hesap veya sunucu veritabanı yoktur. Kayıtlar yalnızca o tarayıcının yerel depolamasında kalır. Tarayıcı verileri silinirse kayıtlar da silinebilir; önemli kayıtları CSV olarak dışa aktar.
