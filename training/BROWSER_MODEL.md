# Bebek AI browser inference

The experimental GPT checkpoint is exported to ONNX and served as static assets from `public/model/`.

- `model.onnx`: ONNX export of the 6-layer, 128-wide BebekGPT checkpoint.
- `tokenizer.json`: the matching byte-level BPE tokenizer.
- The `GPT Modeli` tab runs inference in the visitor's browser using `onnxruntime-web`.
- The existing `Sohbet` tab remains the separate Supabase/Wikipedia retrieval engine.

This is an early from-scratch model trained for only 200 steps. Outputs are experimental and may be incoherent or incorrect. It is intentionally not substituted for the retrieval chat.

To republish assets, run the `Publish Bebek AI browser model` GitHub Actions workflow. It downloads the existing `bebek-ai-checkpoint` artifact, exports ONNX, and commits the two public assets.
