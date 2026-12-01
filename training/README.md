# Bebek AI — sıfırdan model eğitim hattı

Bu klasör, mevcut Next.js/Supabase uygulamasından bağımsız bir Python eğitim hattıdır. Mevcut Wikipedia araştırma motoruna, sohbet API'sine veya Supabase şemasına dokunmaz.

## Güncel deneysel model yapılandırması

- Tokenizer sözlüğü: **6.000 token**
- Transformer katmanı: **6**
- Model genişliği: **128**
- Attention head: **4**
- Context uzunluğu: **128 token**
- MLP genişliği: **4 × model genişliği** (mevcut mimari korunur)
- Toplam eğitilebilir parametre: **1.974.272**
- Eğitim: GitHub Actions üzerinde CPU, 2 epoch × 100 adım, batch size 4
- Eğitim işi zaman aşımı: **90 dakika** (eğitim komutunun kendi güvenlik sınırı 85 dakika)
- Validation ölçümü: her **25 global eğitim adımında** train ve validation loss ayrı ayrı yazdırılır.

Parametre sayısı, tied token embedding/output ağırlığı tek kez sayılarak hesaplanır. Eğitim başlangıcında kod ayrıca gerçek model nesnesinden toplam eğitilebilir parametreyi hesaplayıp log'a yazar. Model rastgele ağırlıklarla sıfırdan başlar; bu yapılandırma tek başına akıcı veya genel amaçlı bir asistan garantisi vermez.

## Eğitim hattı

1. Türkçe Wikipedia kayıtlarını Supabase'den anon anahtarla salt-okunur JSONL olarak dışa aktar.
2. Belge bazında train/validation ayrımı yap.
3. Byte-Level BPE tokenizer'ı yalnızca train belgeleri üzerinde 6.000 sözlük boyutuyla eğit.
4. Rastgele başlatılmış decoder-only Transformer'ı PyTorch ile sıfırdan eğit.
5. Ağırlıkları ve tokenizer'ı GitHub Actions artifact'i olarak sakla.

## GitHub Actions ile eğitim

Workflow: `.github/workflows/train.yml`. Yalnızca manuel `workflow_dispatch` ile başlatılır; Vercel'e veya canlı uygulamaya dağıtım yapmaz.

### GitHub Secrets

Repository > Settings > Secrets and variables > Actions bölümünde:

- `SUPABASE_URL` — Supabase proje URL'si
- `SUPABASE_ANON_KEY` — yalnızca anon/public key; Service Role kullanma
- `HF_TOKEN` — isteğe bağlı, Hugging Face write token
- `HF_REPO_ID` — isteğe bağlı, `kullanici-adi/bebek-ai-modeli` biçiminde model deposu

HF secret'ları yalnızca `publish_hf=true` seçeneği açılacaksa gerekir. Yükleyici private repo kullanır.

### Çalıştırma adımları

1. GitHub > Actions > **Bebek AI - Sıfırdan GPT Eğitimi** workflow'unu aç.
2. **Run workflow** düğmesine bas.
3. İlk denemede `data_source=supabase`, `resume_run_id` boş ve `publish_hf=false` bırak.
4. Workflow, 6.000 token sözlüğü ve 6 katmanlı modeli oluşturur; validation loss değerlerini her 25 adımda log'a yazar.
5. Checkpoint ve tokenizer, başarılı/yarım kalan çalışmanın Artifacts bölümündeki `bebek-ai-checkpoint` dosyasında saklanır (14 gün).

### Logları yorumlama

- `train_loss`: modelin eğitim belgelerindeki tahmini kaybı.
- `validation_loss`: eğitimde kullanılmayan belgelerdeki tahmini kayıp.
- İkisi birlikte düşüyorsa öğrenme sinyali vardır.
- Train loss düşerken validation loss yükselmeye başlarsa ezberleme/overfitting belirtisi olabilir.
- Bu küçük deneyde loss değerleri gürültülü olabilir; tek ölçüm yerine birkaç ardışık ölçümün eğilimine bak.

### Veri kaynağı ve güvenlik

- `supabase`: anon anahtarla `public.bilgiler` tablosundan yalnızca SELECT yapılır. İstek/yetki hatasında mevcut workflow yerel CSV yedeğini kullanabilir.
- `local`: `training/data/wiki.jsonl` veya `training/data/wiki.csv` bulunmalıdır.
- Gerçek anahtarları Git'e ekleme. Supabase service-role key, admin token veya yönetici şifresi kullanma.
- Eğitim çıktıları, veri dosyaları ve checkpoint'ler depoya commit edilmemelidir.
- Wikipedia içeriği CC BY-SA lisans koşullarına tabidir; kaynak URL'si ve atıf metaverisi korunmalıdır.

## Yerel eğitim (alternatif)

Python 3.10+ ve PyTorch gerekir:

```bash
cd training
pip install -r requirements.txt
python export_supabase.py --output data/wiki.jsonl
python train_tokenizer.py --input data/wiki.jsonl --output artifacts/tokenizer.json --vocab-size 6000
python train.py --data data/wiki.jsonl --tokenizer artifacts/tokenizer.json --output artifacts/checkpoint.pt --epochs 2 --steps-per-epoch 100 --batch-size 4 --block-size 128 --layers 6 --eval-every-steps 25
python generate.py --checkpoint artifacts/checkpoint.pt --tokenizer artifacts/tokenizer.json --prompt "Türkiye tarihi"
```

## Hugging Face (isteğe bağlı)

Bu işlem Inference API kullanmaz; kendi eğittiğimiz ağırlıkları ve tokenizer'ı private model deposunda saklar. Tokenı asla Git'e veya sohbete koyma.

```bash
python upload_hf.py --checkpoint artifacts/checkpoint.pt --tokenizer artifacts/tokenizer.json
```

## Önemli sınır

Bu eğitim hattı deneysel model üretir; Vercel üzerinde model eğitimi veya inference çalıştırmaz ve mevcut web uygulamasına otomatik olarak sohbet modeli bağlamaz. Canlı web uygulamasının mevcut bilgi arama davranışı bu değişikliklerle değiştirilmez.
