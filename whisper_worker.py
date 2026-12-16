"""Run one local transcription in a separate process."""
import json
import subprocess
import sys
import wave
from pathlib import Path

def main():
    import imageio_ffmpeg
    import numpy as np
    import whisper

    source, output = map(Path, sys.argv[1:3])
    wav = output.with_suffix(".wav")
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-nostdin", "-v", "error", "-y",
                    "-protocol_whitelist", "file,pipe", "-i", str(source), "-vn", "-ac", "1", "-ar", "16000",
                    "-c:a", "pcm_s16le", str(wav)], check=True, timeout=1800)
    with wave.open(str(wav), "rb") as audio:
        duration = audio.getnframes() / audio.getframerate()
        samples = np.frombuffer(audio.readframes(audio.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    model = whisper.load_model("small", device="cpu")
    result = model.transcribe(samples, language="ko", fp16=False, verbose=None,
                              condition_on_previous_text=False)
    from service_segments import suggest
    cues = [{"start": s["start"], "end": s["end"], "text": s["text"].strip()}
            for s in result["segments"] if s["end"] > s["start"] and s["text"].strip()]
    output.write_text(json.dumps({"duration": duration, "cues": cues,
                                  "candidates": suggest(cues, duration)}, ensure_ascii=False), encoding="utf-8")

if __name__ == "__main__":
    main()
