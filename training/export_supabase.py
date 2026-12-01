"""Export public, read-only Turkish Wikipedia knowledge rows from Supabase to JSONL."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
from typing import Any

import requests
from dotenv import load_dotenv

PAGE_SIZE = 500
COLUMNS = "id,baslik,icerik,kaynak_adi,kaynak_url,konu,parca_sirasi,metadata,created_at"


def export(output: Path) -> int:
    load_dotenv()
    base_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    anon_key = os.getenv("SUPABASE_ANON_KEY", "")
    if not base_url or not anon_key:
        raise SystemExit("SUPABASE_URL ve SUPABASE_ANON_KEY tanımlanmalı.")

    endpoint = f"{base_url}/rest/v1/bilgiler"
    headers = {
        "apikey": anon_key,
        "Authorization": f"Bearer {anon_key}",
        "Accept": "application/json",
    }
    params = {
        "select": COLUMNS,
        "kaynak_url": "like.https://tr.wikipedia.org/wiki/*",
        "order": "created_at.asc,id.asc",
    }

    output.parent.mkdir(parents=True, exist_ok=True)
    seen: set[str] = set()
    count = 0
    offset = 0
    with output.open("w", encoding="utf-8") as handle:
        while True:
            page_headers = {**headers, "Range": f"{offset}-{offset + PAGE_SIZE - 1}"}
            response = requests.get(
                endpoint,
                headers=page_headers,
                params={**params, "limit": PAGE_SIZE, "offset": offset},
                timeout=45,
            )
            response.raise_for_status()
            rows: list[dict[str, Any]] = response.json()
            if not rows:
                break

            for row in rows:
                title = str(row.get("baslik") or "").strip()
                body = str(row.get("icerik") or "").strip()
                source_url = str(row.get("kaynak_url") or "").strip()
                if not title or len(body) < 100 or not source_url.startswith(
                    "https://tr.wikipedia.org/wiki/"
                ):
                    continue
                fingerprint = " ".join(body.casefold().split())
                if fingerprint in seen:
                    continue
                seen.add(fingerprint)

                metadata = row.get("metadata") or {}
                record = {
                    "text": f"{title}\n\n{body}",
                    "title": title,
                    "topic": row.get("konu"),
                    "source_name": row.get("kaynak_adi") or "Türkçe Vikipedi",
                    "source_url": source_url,
                    "chunk_index": row.get("parca_sirasi", 0),
                    "license": metadata.get("license", "CC BY-SA; verify source revision terms"),
                    "metadata": metadata,
                    "created_at": row.get("created_at"),
                }
                handle.write(json.dumps(record, ensure_ascii=False) + "\n")
                count += 1

            offset += len(rows)
            print(f"Okunan sayfa: {offset} | benzersiz kayıt: {count}")
            if len(rows) < PAGE_SIZE:
                break

    print(f"Tamamlandı: {count} kayıt -> {output}")
    return count


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=Path("data/wiki.jsonl"))
    args = parser.parse_args()
    export(args.output)
