"""Publish locally trained weights to Hugging Face Hub (not an inference API)."""
from __future__ import annotations

import argparse
import os
from pathlib import Path

from dotenv import load_dotenv
from huggingface_hub import HfApi


def main():
    load_dotenv()
    parser = argparse.ArgumentParser()
    parser.add_argument("--checkpoint", type=Path, default=Path("artifacts/checkpoint.pt"))
    parser.add_argument("--tokenizer", type=Path, default=Path("artifacts/tokenizer.json"))
    parser.add_argument("--repo-id", default=os.getenv("HF_REPO_ID", ""))
    parser.add_argument("--public", action="store_true", help="Model deposunu herkese açık oluştur.")
    args = parser.parse_args()

    token = os.getenv("HF_TOKEN", "")
    if not token:
        raise SystemExit("HF_TOKEN ortam değişkenini tanımla; tokenı kaynak koda yazma.")
    if not args.repo_id or "/" not in args.repo_id:
        raise SystemExit("--repo-id owner/model veya HF_REPO_ID gerekli.")
    if not args.checkpoint.is_file() or not args.tokenizer.is_file():
        raise SystemExit("Checkpoint ve tokenizer dosyaları bulunamadı.")

    api = HfApi(token=token)
    api.create_repo(
        repo_id=args.repo_id,
        repo_type="model",
        private=not args.public,
        exist_ok=True,
    )
    api.upload_file(
        path_or_fileobj=str(args.checkpoint),
        path_in_repo="checkpoint.pt",
        repo_id=args.repo_id,
        repo_type="model",
    )
    api.upload_file(
        path_or_fileobj=str(args.tokenizer),
        path_in_repo="tokenizer.json",
        repo_id=args.repo_id,
        repo_type="model",
    )
    api.upload_file(
        path_or_fileobj=str(Path(__file__).with_name("model.py")),
        path_in_repo="model.py",
        repo_id=args.repo_id,
        repo_type="model",
    )
    print(f"Model dosyaları yüklendi: https://huggingface.co/{args.repo_id}")


if __name__ == "__main__":
    main()
