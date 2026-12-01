"""Export the trained BebekGPT checkpoint to a browser-loadable ONNX graph."""
from __future__ import annotations
import argparse
from pathlib import Path
import torch
from model import BebekGPT

class ExportWrapper(torch.nn.Module):
    def __init__(self, model: BebekGPT):
        super().__init__()
        self.model = model
    def forward(self, tokens: torch.Tensor):
        logits, _ = self.model(tokens)
        return logits

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--checkpoint",type=Path,required=True)
    p.add_argument("--output",type=Path,required=True)
    args=p.parse_args()
    ckpt=torch.load(args.checkpoint,map_location="cpu",weights_only=True)
    model=BebekGPT(**ckpt["model_config"])
    model.load_state_dict(ckpt["model_state"])
    model.eval()
    wrapper=ExportWrapper(model).eval()
    sample=torch.ones((1,8),dtype=torch.long)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    torch.onnx.export(
        wrapper,(sample,),str(args.output),
        input_names=["tokens"],output_names=["logits"],
        dynamic_axes={"tokens":{1:"sequence"},"logits":{1:"sequence"}},
        opset_version=17,dynamo=False,
        do_constant_folding=True,
    )
    print(f"ONNX exported: {args.output} ({args.output.stat().st_size} bytes)")

if __name__=="__main__":
    main()
