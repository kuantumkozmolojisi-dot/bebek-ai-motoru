"""Train Bebek AI's own byte-level BPE tokenizer on training documents only."""
from __future__ import annotations

import argparse
from pathlib import Path

from tokenizers import Tokenizer, decoders, models, pre_tokenizers, trainers

from data_utils import load_documents, split_documents


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, default=Path("data/wiki.jsonl"))
    parser.add_argument("--output", type=Path, default=Path("artifacts/tokenizer.json"))
    parser.add_argument("--vocab-size", type=int, default=8000)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    if args.vocab_size < 512:
        raise SystemExit("vocab-size en az 512 olmalı.")
    if not args.input.exists():
        raise SystemExit(f"Veri dosyası bulunamadı: {args.input}")

    documents = load_documents(args.input)
    train_documents, validation_documents = split_documents(documents, seed=args.seed)
    tokenizer = Tokenizer(models.BPE(unk_token="<unk>"))
    tokenizer.pre_tokenizer = pre_tokenizers.ByteLevel(add_prefix_space=False)
    tokenizer.decoder = decoders.ByteLevel()
    trainer = trainers.BpeTrainer(
        vocab_size=args.vocab_size,
        min_frequency=2,
        special_tokens=["<pad>", "<unk>", "<bos>", "<eos>"],
        initial_alphabet=pre_tokenizers.ByteLevel.alphabet(),
        show_progress=True,
    )
    tokenizer.train_from_iterator(train_documents, trainer=trainer)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    tokenizer.save(str(args.output))
    print(
        f"Tokenizer kaydedildi: {args.output}; vocabulary={tokenizer.get_vocab_size()}; "
        f"train_docs={len(train_documents)}; held_out_docs={len(validation_documents)}"
    )


if __name__ == "__main__":
    main()
