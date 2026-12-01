"""Sıfırdan küçük GPT eğitimi; checkpoint ve düzenli validation ölçümü."""
from __future__ import annotations

import argparse
import hashlib
import random
from pathlib import Path

import torch
from tokenizers import Tokenizer

from data_utils import load_documents, split_documents
from model import BebekGPT


def encode_documents(documents, tokenizer, eos_id):
    stream = []
    for document in documents:
        ids = tokenizer.encode(document).ids
        if ids:
            stream.extend(ids)
            stream.append(eos_id)
    return torch.tensor(stream, dtype=torch.long)


def get_batch(data, batch_size, block_size, device):
    if len(data) <= block_size + 1:
        raise ValueError("Token verisi block_size için çok kısa.")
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
        for _ in range(5):
            x, y = get_batch(data, batch_size, block_size, device)
            _, loss = model(x, y)
            losses.append(float(loss.item()))
        result[name] = sum(losses) / len(losses)
    model.train()
    return result


def save_checkpoint(path, model, optimizer, epoch, step, global_step, metrics, data_sha256):
    path.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "model_state": model.state_dict(),
            "model_config": model.config,
            "optimizer_state": optimizer.state_dict(),
            "epoch": epoch,
            "step_in_epoch": step,
            "global_step": global_step,
            "metrics": metrics,
            "training_mode": "from_scratch",
            "data_sha256": data_sha256,
        },
        path,
    )


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--data", type=Path, default=Path("data/wiki.jsonl"))
    p.add_argument("--tokenizer", type=Path, default=Path("artifacts/tokenizer.json"))
    p.add_argument("--output", type=Path, default=Path("artifacts/checkpoint.pt"))
    p.add_argument("--epochs", type=int, default=2)
    p.add_argument("--steps-per-epoch", type=int, default=100)
    p.add_argument("--batch-size", type=int, default=4)
    p.add_argument("--block-size", type=int, default=128)
    p.add_argument("--layers", type=int, default=6)
    p.add_argument("--eval-every-steps", type=int, default=25)
    p.add_argument("--save-every-steps", type=int, default=25)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--resume", action="store_true")
    a = p.parse_args()

    if min(
        a.epochs, a.steps_per_epoch, a.batch_size, a.block_size,
        a.layers, a.eval_every_steps, a.save_every_steps
    ) < 1:
        p.error("Tüm eğitim parametreleri pozitif olmalı.")
    if not a.data.is_file() or not a.tokenizer.is_file():
        p.error("Veri veya tokenizer bulunamadı.")

    data_sha256 = hashlib.sha256(a.data.read_bytes()).hexdigest()
    random.seed(a.seed)
    torch.manual_seed(a.seed)
    docs = load_documents(a.data)
    train_docs, val_docs = split_documents(docs, seed=a.seed)
    tokenizer = Tokenizer.from_file(str(a.tokenizer))
    eos = tokenizer.token_to_id("<eos>")
    if eos is None:
        p.error("Tokenizer <eos> tokenı içermiyor.")

    train_data = encode_documents(train_docs, tokenizer, eos)
    val_data = encode_documents(val_docs, tokenizer, eos)
    if min(len(train_data), len(val_data)) <= a.block_size + 1:
        p.error("Token sayısı yetersiz; daha fazla veri veya küçük block-size gerekli.")

    device = "cuda" if torch.cuda.is_available() else "cpu"
    state = None
    if a.resume:
        if not a.output.is_file():
            p.error("--resume seçildi ama checkpoint yok.")
        state = torch.load(a.output, map_location="cpu", weights_only=False)
        if state["model_config"]["vocab_size"] != tokenizer.get_vocab_size():
            p.error("Checkpoint ve tokenizer sözlüğü uyuşmuyor.")
        if state.get("data_sha256") != data_sha256:
            p.error("Eğitim verisi checkpoint ile aynı değil; aynı veri sürümünü kullan.")
        model = BebekGPT(**state["model_config"]).to(device)
        model.load_state_dict(state["model_state"])
    else:
        model = BebekGPT(
            vocab_size=tokenizer.get_vocab_size(),
            block_size=a.block_size,
            width=128,
            heads=4,
            layers=a.layers,
        ).to(device)

    optimizer = torch.optim.AdamW(model.parameters(), lr=3e-4, weight_decay=0.1)
    epoch0, step0, global_step = 0, 0, 0
    if state:
        optimizer.load_state_dict(state["optimizer_state"])
        epoch0 = int(state["epoch"])
        step0 = int(state["step_in_epoch"])
        global_step = int(state["global_step"])
        if step0 >= a.steps_per_epoch:
            epoch0 += 1
            step0 = 0

    parameter_count = sum(parameter.numel() for parameter in model.parameters() if parameter.requires_grad)
    print(
        f"Model yapılandırması: vocab={model.config['vocab_size']}, "
        f"layers={model.config['layers']}, width={model.config['width']}, "
        f"heads={model.config['heads']}, context={model.config['block_size']}",
        flush=True,
    )
    print(f"Toplam eğitilebilir parametre: {parameter_count:,}", flush=True)
    print(
        f"Cihaz={device}; belge={len(train_docs)} train/{len(val_docs)} validation; "
        f"validation_interval={a.eval_every_steps} adım",
        flush=True,
    )
    print(f"Başlangıç: epoch={epoch0 + 1}, step={step0}, global_step={global_step}", flush=True)

    last_metrics = {}
    for epoch in range(epoch0, a.epochs):
        first = step0 if epoch == epoch0 else 0
        for step in range(first, a.steps_per_epoch):
            x, y = get_batch(train_data, a.batch_size, a.block_size, device)
            _, loss = model(x, y)
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            global_step += 1
            next_step = step + 1

            if global_step % 10 == 0:
                print(
                    f"epoch={epoch + 1} step={next_step} global={global_step} "
                    f"train_batch_loss={loss.item():.4f}",
                    flush=True,
                )

            if global_step % a.eval_every_steps == 0:
                last_metrics = estimate_loss(
                    model, train_data, val_data, a.batch_size, a.block_size, device
                )
                print(
                    f"VALIDATION epoch={epoch + 1} step={next_step} global={global_step} "
                    f"train_loss={last_metrics['train']:.4f} "
                    f"validation_loss={last_metrics['validation']:.4f}",
                    flush=True,
                )

            if global_step % a.save_every_steps == 0:
                save_checkpoint(
                    a.output, model, optimizer, epoch, next_step,
                    global_step, last_metrics, data_sha256
                )

        if not last_metrics or global_step % a.eval_every_steps != 0:
            last_metrics = estimate_loss(
                model, train_data, val_data, a.batch_size, a.block_size, device
            )
            print(
                f"VALIDATION epoch={epoch + 1} step={a.steps_per_epoch} global={global_step} "
                f"train_loss={last_metrics['train']:.4f} "
                f"validation_loss={last_metrics['validation']:.4f}",
                flush=True,
            )
        save_checkpoint(
            a.output, model, optimizer, epoch + 1, 0,
            global_step, last_metrics, data_sha256
        )
        step0 = 0

    print(f"Eğitim döngüsü tamamlandı; checkpoint={a.output}", flush=True)


if __name__ == "__main__":
    main()
