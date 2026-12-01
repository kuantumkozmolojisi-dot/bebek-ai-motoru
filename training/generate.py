"""Generate a short continuation using a locally trained BebekGPT checkpoint."""
from __future__ import annotations

import argparse
from pathlib import Path

import torch
from tokenizers import Tokenizer

from model import BebekGPT


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--checkpoint", type=Path, default=Path("artifacts/checkpoint.pt"))
    parser.add_argument("--tokenizer", type=Path, default=Path("artifacts/tokenizer.json"))
    parser.add_argument("--prompt", type=str, required=True)
    parser.add_argument("--max-new-tokens", type=int, default=120)
    parser.add_argument("--temperature", type=float, default=0.9)
    args = parser.parse_args()

    device = "cuda" if torch.cuda.is_available() else "cpu"
    checkpoint = torch.load(args.checkpoint, map_location=device, weights_only=True)
    tokenizer = Tokenizer.from_file(str(args.tokenizer))
    model = BebekGPT(**checkpoint["model_config"]).to(device)
    model.load_state_dict(checkpoint["model_state"])
    model.eval()

    ids = tokenizer.encode(args.prompt).ids
    if not ids:
        raise SystemExit("Prompt boş token üretti.")
    tokens = torch.tensor([ids], dtype=torch.long, device=device)
    with torch.no_grad():
        for _ in range(args.max_new_tokens):
            context = tokens[:, -model.config["block_size"] :]
            logits, _ = model(context)
            logits = logits[:, -1, :] / max(args.temperature, 1e-4)
            probs = torch.softmax(logits, dim=-1)
            next_token = torch.multinomial(probs, num_samples=1)
            tokens = torch.cat((tokens, next_token), dim=1)
    print(tokenizer.decode(tokens[0].tolist()))


if __name__ == "__main__":
    main()
