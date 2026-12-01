"""Supabase'ten anon anahtarla salt-okunur dışa aktarım; isteğe bağlı yerel fallback."""
from __future__ import annotations
import argparse, csv, json, os
from pathlib import Path
from typing import Any
import requests
from dotenv import load_dotenv

PAGE_SIZE = 500
COLUMNS = "id,baslik,icerik,kaynak_adi,kaynak_url,konu,parca_sirasi,metadata,created_at"

def copy_fallback(source: Path, output: Path) -> int:
    if not source.is_file(): raise FileNotFoundError(f"Yedek dosya bulunamadı: {source}")
    output.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with output.open("w", encoding="utf-8") as target:
        if source.suffix.lower() == ".csv":
            with source.open(encoding="utf-8-sig", newline="") as handle:
                for row in csv.DictReader(handle):
                    body = str(row.get("text") or row.get("icerik") or "").strip()
                    title = str(row.get("title") or row.get("baslik") or "").strip()
                    if not body: continue
                    record = {"text": f"{title}\n\n{body}" if title and title not in body else body,
                              "title": title, "source_name": row.get("source_name") or row.get("kaynak_adi") or "Yerel veri",
                              "source_url": row.get("source_url") or row.get("kaynak_url") or "",
                              "license": row.get("license") or "Lisans doğrulanmalı"}
                    target.write(json.dumps(record, ensure_ascii=False) + "\n"); count += 1
        else:
            with source.open(encoding="utf-8") as handle:
                for line in handle:
                    if not line.strip(): continue
                    item = json.loads(line)
                    body = str(item.get("text") or item.get("icerik") or "").strip()
                    if not body: continue
                    item["text"] = body
                    target.write(json.dumps(item, ensure_ascii=False) + "\n"); count += 1
    if count < 2: raise ValueError("Yedek dosyada en az iki metin kaydı bulunmalı.")
    print(f"Yerel yedek veri: {count} kayıt -> {output}")
    return count

def export_supabase(output: Path) -> int:
    base = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_ANON_KEY", "")
    if not base or not key: raise RuntimeError("SUPABASE_URL veya SUPABASE_ANON_KEY eksik.")
    headers = {"apikey": key, "Authorization": f"Bearer {key}", "Accept": "application/json"}
    params = {"select": COLUMNS, "kaynak_url": "like.https://tr.wikipedia.org/wiki/*", "order": "created_at.asc,id.asc"}
    output.parent.mkdir(parents=True, exist_ok=True)
    seen, count, offset = set(), 0, 0
    with output.open("w", encoding="utf-8") as handle:
        while True:
            response = requests.get(f"{base}/rest/v1/bilgiler", headers={**headers, "Range": f"{offset}-{offset+PAGE_SIZE-1}"},
                                    params={**params, "limit": PAGE_SIZE, "offset": offset}, timeout=45)
            response.raise_for_status()
            rows: list[dict[str, Any]] = response.json()
            if not rows: break
            for row in rows:
                title, body, url = str(row.get("baslik") or "").strip(), str(row.get("icerik") or "").strip(), str(row.get("kaynak_url") or "").strip()
                if not title or len(body) < 100 or not url.startswith("https://tr.wikipedia.org/wiki/"): continue
                fingerprint = " ".join(body.casefold().split())
                if fingerprint in seen: continue
                seen.add(fingerprint)
                metadata = row.get("metadata") or {}
                item = {"text": f"{title}\n\n{body}", "title": title, "topic": row.get("konu"),
                        "source_name": row.get("kaynak_adi") or "Türkçe Vikipedi", "source_url": url,
                        "chunk_index": row.get("parca_sirasi", 0),
                        "license": metadata.get("license", "CC BY-SA; verify source revision terms"),
                        "metadata": metadata, "created_at": row.get("created_at")}
                handle.write(json.dumps(item, ensure_ascii=False) + "\n"); count += 1
            offset += len(rows)
            print(f"Okunan satır: {offset} | uygun kayıt: {count}")
            if len(rows) < PAGE_SIZE: break
    if count < 2: raise ValueError("Supabase eğitim için en az iki uygun kayıt döndürmedi.")
    return count

def main():
    load_dotenv()
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=Path("data/wiki.jsonl"))
    parser.add_argument("--fallback", type=Path)
    args = parser.parse_args()
    try:
        count = export_supabase(args.output)
        print(f"Supabase dışa aktarımı tamamlandı: {count} kayıt")
    except Exception as exc:
        if not args.fallback: raise
        print(f"Supabase başarısız ({type(exc).__name__}: {exc}); yerel yedek deneniyor.")
        copy_fallback(args.fallback, args.output)

if __name__ == "__main__": main()
