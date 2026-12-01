"""Train a tiny GPT-style model from scratch; no pretrained weights are loaded."""
from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

import torch
from tokenizers import Tokenizer

from model import BebekGPT


def load_documents(path: Path) -> list[str]:
    documents = []
    with path.open(encoding="utf-8") as handle:
        for line in handle:
            if line.strip():
                text = str(json.loads(line).get("text", "")).strip()
                if text:
                    documents.append(text)
    if len(documents) < 2:
        raise SystemExit("Eğitim için en az iki metin kaydı gerekli.")
    return documents


def encode_documents(documents: list[str], tokenizer: Tokenizer, eos_id: int):
    streams = []
    for document in documents:
        ids = tokenizer.encode(document).ids
        if ids:
            streams.extend(ids)
            streams.append(eos_id)
    return torch.tensor(streams, dtype=torch.long)


def get_batch(data: torch.Tensor, batch_size: int, block_size: int, device: str):
    starts = torch.randint(0, len(data) - block_size - 1, (batch_size,))
    x = torch.stack([data[i : i + block_size] for i in starts])
    y = torch.stack([data[i + 1 : i + block_size + 1] for i in starts])
    return x.to(device), y.to(device)


@torch.no_grad()
def estimate_loss(model, train_data, val_data, batch_size, block_size, device):
    model.eval()
    result = {}
    for name, data in (("train", train_data), ("validation", val_data)):
        losses = []
        for _ in range(20):
            x, y = get_batch(data, batch_size, block_size, device)
            _, loss = model(x, y)
            losses.append(float(loss.item()))
        result[name] = sum(losses) / len(losses)
    model.train()
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, default=Path("data/wiki.jsonl"))
    parser.add_argument("--tokenizer", type=Path, default=Path("artifacts/tokenizer.json"))
    parser.add_argument("--output", type=Path, default=Path("artifacts/checkpoint.pt"))
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--steps-per-epoch", type=int, default=500)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--block-size", type=int, default=128)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    if not args.data.exists() or not args.tokenizer.exists():
        raise SystemExit("Önce veri dışa aktarımı ve tokenizer eğitimini tamamla.")
    random.seed(args.seed)
    torch.manual_seed(args.seed)
    documents = load_documents(args.data)
    random.shuffle(documents)
    split = max(1, int(len(documents) * 0.95))
    train_docs, val_docs = documents[:split], documents[split:]
    if not val_docs:
        val_docs = train_docs[-1:]
        train_docs = train_docs[:-1]

    tokenizer = Tokenizer.from_file(str(args.tokenizer))
    eos_id = tokenizer.token_to_id("<eos>")
    if eos_id is None:
        raise SystemExit("Tokenizer'da <eos> özel tokenı bulunamadı.")
    train_data = encode_documents(train_docs, tokenizer, eos_id)
    val_data = encode_documents(val_docs, tokenizer, eos_id)
    if min(len(train_data), len(val_data)) <= args.block_size + 1:
        raise SystemExit("Veri block-size için çok küçük; daha fazla kayıt ekle veya block-size azalt.")

    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Cihaz: {device} | belgeler: {len(train_docs)} train / {len(val_docs)} validation")
    print(f"Token: {len(train_data):,} train / {len(val_data):,} validation")
    model = BebekGPT(
        vocab_size=tokenizer.get_vocab_size(),
        block_size=args.block_size,
    ).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=3e-4, weight_decay=0.1)
    best_val = float("inf")

    for epoch in range(args.epochs):
        for step in range(args.steps_per_epoch):
            x, y = get_batch(train_data, args.batch_size, args.block_size, device)
            _, loss = model(x, y)
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            if (step + 1) % 100 == 0:
                print(f"epoch={epoch + 1} step={step + 1} train_loss={loss.item():.4f}")

        metrics = estimate_loss(
            model, train_data, val_data, args.batch_size, args.block_size, device
        )
        print(f"epoch={epoch + 1} metrics={metrics}")
        if metrics["validation"] < best_val:
            best_val = metrics["validation"]
            args.output.parent.mkdir(parents=True, exist_ok=True)
            torch.save(
                {
                    "model_state": model.state_dict(),
                    "model_config": model.config,
                    "metrics": metrics,
                    "epoch": epoch + 1,
                    "seed": args.seed,
                    "training_mode": "from_scratch",
                },
                args.output,
            )
            tokenizer_path = args.output.with_name("tokenizer.json")
            tokenizer.save(str(tokenizer_path))
            print(f"En iyi checkpoint kaydedildi: {args.output}")

    print(f"Eğitim bitti. En iyi validation loss: {best_val:.4f}")


if __name__ == "__main__":
    main()
