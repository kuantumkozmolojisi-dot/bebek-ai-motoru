"""Deterministic document-level split shared by tokenizer and model training."""
from __future__ import annotations

import json
import random
from pathlib import Path


def load_documents(path: Path) -> list[str]:
    documents: list[str] = []
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            if line.strip():
                text = str(json.loads(line).get("text", "")).strip()
                if text:
                    documents.append(text)
    if len(documents) < 2:
        raise ValueError("Eğitim için en az iki metin kaydı gerekli.")
    return documents


def split_documents(documents: list[str], seed: int = 42, validation_fraction: float = 0.05):
    shuffled = list(documents)
    random.Random(seed).shuffle(shuffled)
    validation_count = max(1, int(len(shuffled) * validation_fraction))
    if validation_count >= len(shuffled):
        validation_count = 1
    return shuffled[validation_count:], shuffled[:validation_count]
