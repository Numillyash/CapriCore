import json
import os
from pathlib import Path

import torch
from safetensors.torch import load_file

root = Path(__file__).resolve().parent
weights = Path(os.environ.get("BILL_WEIGHTS", root / "weights"))
data = json.loads((root / "data.json").read_text("utf8"))
torch.set_num_threads(int(os.environ.get("BILL_THREADS", "2")))


@torch.inference_mode()
def encode():
    import librosa
    import pyloudnorm as ln

    from chatterbox.models.s3tokenizer import S3Tokenizer
    from chatterbox.tts_turbo import AutoTokenizer, VoiceEncoder, punc_norm

    tok = AutoTokenizer.from_pretrained(str(weights), local_files_only=True)
    print("Tokenizer", len(tok))
    assert len(tok) == 50276
    s3 = S3Tokenizer().eval()
    s3.load_state_dict(
        {
            k[10:]: v
            for k, v in load_file(weights / "s3gen_meanflow.safetensors").items()
            if k.startswith("tokenizer.")
        }
    )
    ve = VoiceEncoder().eval()
    ve.load_state_dict(load_file(weights / "ve.safetensors"))

    def codes(y, limit=None):
        tokens, lengths = s3.forward([y], max_len=limit)
        assert tokens.numel() == lengths.item()
        return tokens.flatten().tolist()

    y, sr = librosa.load(root / "b" / f"{data['ref']}.wav", sr=24000)
    y = y * 10 ** ((-27 - ln.Meter(sr).integrated_loudness(y)) / 20)
    y = librosa.resample(y, orig_sr=sr, target_sr=16000)
    o = {
        "prompt": codes(y, 375),
        "speaker": ve.embeds_from_wavs([y], sample_rate=16000).mean(axis=0).tolist(),
        "speech": {},
        "text": {},
    }
    for i in data["splits"]["eval"] + data["splits"]["A"]:
        text = punc_norm(data["items"][str(i)]["text"])
        o["text"][str(i)] = tok(text).input_ids
        for g in "ab":
            y, _ = librosa.load(root / g / f"{i}.wav", sr=16000)
            o["speech"][g + str(i)] = codes(y)
        print(i, len(o["text"][str(i)]), len(o["speech"]["a" + str(i)]), flush=True)
        (root / "codes.json").write_text(json.dumps(o), "utf8")


if __name__ == "__main__":
    encode()
