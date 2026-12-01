"""JSONL/CSV veri yükleme ve deterministik belge-bazlı ayırma."""
from __future__ import annotations
import csv, json, random
from pathlib import Path

def load_documents(path: Path) -> list[str]:
    documents = []
    if path.suffix.lower() == ".csv":
        with path.open(encoding="utf-8-sig", newline="") as handle:
            rows = csv.DictReader(handle)
            for row in rows:
                text = str(row.get("text") or row.get("icerik") or "").strip()
                title = str(row.get("title") or row.get("baslik") or "").strip()
                value = f"{title}\n\n{text}" if title and title not in text else text
                if value: documents.append(value)
    else:
        with path.open(encoding="utf-8") as handle:
            for line in handle:
                if line.strip():
                    item = json.loads(line)
                    text = str(item.get("text") or item.get("icerik") or "").strip()
                    title = str(item.get("title") or item.get("baslik") or "").strip()
                    value = f"{title}\n\n{text}" if title and title not in text else text
                    if value: documents.append(value)
    if len(documents) < 2:
        raise ValueError("Eğitim için en az iki metin kaydı gerekli.")
    return documents

def split_documents(documents: list[str], seed: int = 42, validation_fraction: float = 0.05):
    if not 0 < validation_fraction < 1:
        raise ValueError("validation_fraction 0 ile 1 arasında olmalı.")
    shuffled = list(documents)
    random.Random(seed).shuffle(shuffled)
    count = max(1, int(len(shuffled) * validation_fraction))
    if count >= len(shuffled): count = 1
    return shuffled[count:], shuffled[:count]
