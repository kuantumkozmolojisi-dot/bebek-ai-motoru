# Bebek AI — sıfırdan model eğitim hattı

Bu klasör, mevcut Next.js/Supabase uygulamasından bağımsız bir Python eğitim hattıdır. Mevcut Wikipedia araştırma motoruna, sohbet API'sine veya Supabase şemasına dokunmaz.

## İlk hedef

- Türkçe Wikipedia kayıtlarını Supabase'den salt-okunur şekilde JSONL olarak dışa aktar.
- Belge bazında train/validation ayrımı yap.
- Kendi Byte-Pair Encoding (BPE) tokenizer'ımızı eğit.
- Rastgele başlatılmış küçük decoder-only Transformer'ı PyTorch ile sıfırdan eğit.
- Ağırlıkları ve tokenizer'ı yerel olarak kaydet.

> Bu ilk deneysel modeldir; Claude seviyesinde olması beklenmez. Yaklaşık 1–2 milyon parametreli küçük bir başlangıç modeliyle veri hattını ve eğitim döngüsünü doğrularız. Daha fazla veri ve hesaplama geldikçe model boyutu artırılır.

## En kolay başlangıç: ücretsiz Google Colab

[**Bebek AI ücretsiz eğitim defterini Colab'da aç**](https://colab.research.google.com/github/kuantumkozmolojisi-dot/bebek-ai-motoru/blob/feat/scratch-model-training-pipeline/training/Bebek_AI_Free_Colab.ipynb)

Colab'da Runtime > Change runtime type bölümünden GPU seçeneği varsa T4 GPU seç. Ücretsiz GPU erişimi ve oturum süresi garanti değildir. Defter, model dosyalarını Google Drive'a kaydeder; Supabase'e sadece okuma yapar.

Colab sol menüsündeki Secrets alanına `SUPABASE_URL` ve `SUPABASE_ANON_KEY` ekle. Service-role key veya admin token kullanma. İsteğe bağlı Hugging Face yüklemesi için `HF_TOKEN` ve `HF_REPO_ID` secret'ları da eklenebilir.

## 1. Yerel ortam (alternatif)

Python 3.10+ önerilir.

```bash
cd training
python -m venv .venv
# Windows: .venv\Scripts\activate
# Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
```

PyTorch kurulumu cihazına uygun CPU/CUDA sürümüyle yapılmalıdır: https://pytorch.org/get-started/locally/

## 2. Supabase verisini dışa aktar

Proje kökünde veya `training/.env` içinde şu değerleri tanımla:

```env
SUPABASE_URL=https://PROJECT.supabase.co
SUPABASE_ANON_KEY=...
```

Dışa aktarma anon anahtarıyla ve salt-okunur yapılır; service-role anahtarı gerekmez.

```bash
python export_supabase.py --output data/wiki.jsonl
```

Komut yalnızca Türkçe Wikipedia kaynak URL'si olan satırları okur. Kaynak URL'si, kaynak adı, konu ve metadata atıf için JSONL'de korunur. Kayıtlar silinmez veya güncellenmez.

## 3. Kendi tokenizer'ımız

```bash
python train_tokenizer.py --input data/wiki.jsonl --output artifacts/tokenizer.json --vocab-size 8000
```

Tokenizer yalnızca eğitim bölümündeki belgelerden öğrenir; doğrulama belgeleri dışarıda tutulur.

## 4. Modeli sıfırdan eğit

```bash
python train.py --data data/wiki.jsonl --tokenizer artifacts/tokenizer.json --output artifacts/checkpoint.pt --epochs 3
```

GPU varsa otomatik kullanılır; yoksa CPU'da küçük deneme yapılır. Ücretsiz GPU oturumları kesilebilir; checkpoint dosyasını güvenli biçimde sakla.

## 5. Metin üret

```bash
python generate.py --checkpoint artifacts/checkpoint.pt --tokenizer artifacts/tokenizer.json --prompt "Türkiye'nin tarihi"
```

## 6. Hugging Face Hub'a model dosyalarını yükle (isteğe bağlı)

Bu işlem **Inference API kullanmaz**. Kendi eğittiğimiz ağırlık ve tokenizer dosyalarını model deposunda saklar.

```env
HF_TOKEN=hf_...
HF_REPO_ID=kullanici-adi/bebek-ai-v0
```

Önce özel (private) depo olarak yükle:

```bash
python upload_hf.py --checkpoint artifacts/checkpoint.pt --tokenizer artifacts/tokenizer.json
```

Yalnızca özellikle herkese açmak istersen `--public` ekle. Tokenı asla Git'e veya sohbete koyma.

## Veri ve lisans notu

Wikipedia içeriği CC BY-SA lisans koşullarına tabidir. Kaynak URL'si ve atıf metaverisi eğitim dışa aktarımında korunur. Model ağırlıklarının dağıtımından önce lisans yükümlülükleri ayrıca değerlendirilmelidir.

## Güvenlik

- Gerçek anahtarları Git'e ekleme.
- Supabase service-role key, admin token veya yönetici şifresi kullanma.
- Eğitim çıktıları, veri dosyaları ve checkpoint'ler depoya commit edilmemelidir.
- Bu hat eğitim deneyi içindir; Vercel üzerinde model eğitimi veya inference çalıştırmaz.
