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

Yükleyici her durumda depoyu private olarak oluşturur ve mevcut depo görünürlüğünü de private yapar. Tokenı asla Git'e veya sohbete koyma.

## Veri ve lisans notu

Wikipedia içeriği CC BY-SA lisans koşullarına tabidir. Kaynak URL'si ve atıf metaverisi eğitim dışa aktarımında korunur. Model ağırlıklarının dağıtımından önce lisans yükümlülükleri ayrıca değerlendirilmelidir.

## Güvenlik

- Gerçek anahtarları Git'e ekleme.
- Supabase service-role key, admin token veya yönetici şifresi kullanma.
- Eğitim çıktıları, veri dosyaları ve checkpoint'ler depoya commit edilmemelidir.
- Bu hat eğitim deneyi içindir; Vercel üzerinde model eğitimi veya inference çalıştırmaz.


---

## GitHub Actions ile Colab kullanmadan eğitim

Yeni workflow: `.github/workflows/train.yml`. Sadece `workflow_dispatch` ile manuel başlatılır; Vercel'e veya canlı uygulamaya dağıtım yapmaz.

### GitHub Secrets

Repository > Settings > Secrets and variables > Actions > New repository secret bölümünden:

- `SUPABASE_URL` — Supabase proje URL'si
- `SUPABASE_ANON_KEY` — yalnızca anon/public key; Service Role kullanma
- `HF_TOKEN` — isteğe bağlı, Hugging Face write token
- `HF_REPO_ID` — isteğe bağlı, `kullanici-adi/bebek-ai-modeli` biçiminde model deposu

HF secret'ları yalnızca `publish_hf` seçeneği açılacaksa gerekir. Yükleyici private repo oluşturur; workflow public seçeneği geçmez.

### Veri kaynağı

- `supabase`: anon anahtarla `public.bilgiler` tablosundan yalnızca SELECT yapılır. İstek veya yetki hatası olursa `training/data/wiki.csv` dosyası varsa yerel yedeğe geçilir.
- `local`: depoda `training/data/wiki.jsonl` veya `training/data/wiki.csv` bulunmalıdır. JSONL kayıtlarında `text` alanı; CSV'de `text` veya `icerik` sütunu gerekir. İsteğe bağlı `title`, `source_url`, `source_name`, `license` sütunları kaynak bilgisini taşır.

Gerçek eğitim verisini depoya eklemek zorunda değilsin; ancak Supabase başarısızsa yerel fallback dosyasının mevcut olması gerekir. Veri dosyalarını lisans ve gizlilik açısından kontrol et.

### Çalıştırma

1. PR birleştirildikten sonra GitHub > Actions > **Bebek AI - Sıfırdan GPT Eğitimi** workflow'unu aç.
2. **Run workflow** düğmesine bas.
3. İlk denemede `data_source=supabase), `resume_run_id` boş ve `publish_hf=false) bırak.
4. **Run workflow** ile başlat. Loglarda veri sayısı, tokenizer, cihaz, eğitim loss değerleri ve örnek üretim görünür.
5. Başarılı veya kesilmiş bir çalışmanın Run ID'sini kopyala. Devam için aynı veri kaynağını seçip `resume_run_id` alanına bu ID'yi yaz. Checkpoint artifact'i 14 gün saklanır; aynı tokenizer, veri dosyası SHA-256 kontrolü ve optimizer durumu kullanılır; veri değişmişse işlem durur.
6. Hugging Face'e göndermek istersen `publish_hf=true) seç ve önce `HF_TOKEN` ile `HF_REPO_ID` secrets'larını ekle.

Checkpoint ve tokenizer, ilgili Actions çalışmasının **Artifacts** bölümünde `bebek-ai-checkpoint` adıyla bulunur. Eğitim logları **Jobs > train** altında; Hugging Face yükleme logları **Jobs > publish-hf** altında görünür.

### Süre ve ücretsiz kullanım tahmini

- Runner: `ubuntu-latest` CPU; GPU kullanılmaz.
- Eğitim ayarı: 2 epoch × 100 adım, batch 4, context 128, 4.000 token sözlüğü.
- Zaman aşımı: eğitim işi 45 dakika; HF yükleme işi 15 dakika.
- Küçük/orta veri setinde yaklaşık 10–35 dakika beklenir; gerçek süre veri miktarına ve GitHub runner yoğunluğuna göre değişir. Büyük veri setinde süre 45 dakikaya yaklaşabilir.
- Bu depo public ve workflow standart GitHub-hosted runner kullanır; public depolardaki standart runner dakikaları ücretsizdir. Artifact saklama 14 günle sınırlandırılmıştır. GitHub hesap/organizasyon ayarları veya ilerideki platform politikaları değişirse GitHub Actions kullanım ekranını kontrol et.

Bu süre yalnızca başlangıç deneyi içindir; küçük bir GPT'nin güçlü, genel amaçlı Türkçe asistan olması beklenmemelidir. Model tamamen rastgele ağırlıklarla başlar; önceden eğitilmiş model veya dış LLM API kullanılmaz.
