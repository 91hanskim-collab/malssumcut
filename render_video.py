"""Render one or two chronological selections into a single MP4."""
import math
import re
import subprocess

def validate_ranges(value):
    if not isinstance(value, list) or not 1 <= len(value) <= 2:
        raise ValueError("한 개 또는 두 개의 구간을 선택해 주세요.")
    ranges = []
    for item in value:
        if not isinstance(item, dict):
            raise ValueError("구간 형식이 올바르지 않아요.")
        try:
            start, end = float(item["start"]), float(item["end"])
        except (KeyError, TypeError, ValueError):
            raise ValueError("시작과 끝 시간을 확인해 주세요.")
        if not math.isfinite(start) or not math.isfinite(end) or start < 0 or end <= start or end > 86400:
            raise ValueError("시작과 끝 시간을 확인해 주세요.")
        ranges.append((start, end))
    ranges.sort()
    if any(a[1] > b[0] for a, b in zip(ranges, ranges[1:])):
        raise ValueError("선택한 두 구간이 겹쳐요. 시간을 조정해 주세요.")
    return ranges

def render(source, output, ranges):
    import imageio_ffmpeg
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    probe = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-protocol_whitelist", "file,pipe", "-i", str(source)],
                           capture_output=True, text=True, timeout=60).stderr
    match = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", probe)
    if not match:
        raise ValueError("영상 길이를 확인하지 못했어요.")
    duration = int(match[1])*3600 + int(match[2])*60 + float(match[3])
    if any(end > duration + 0.1 for _, end in ranges):
        raise ValueError("영상 길이를 벗어난 구간이 있어요.")
    audio = bool(re.search(r"Stream .*Audio:", probe))
    n = len(ranges)
    filters = []
    if n > 1:
        filters.append(f"[0:v]split={n}" + "".join(f"[vi{i}]" for i in range(n)))
        if audio:
            filters.append(f"[0:a]asplit={n}" + "".join(f"[ai{i}]" for i in range(n)))
    for i, (start, end) in enumerate(ranges):
        v = f"[vi{i}]" if n > 1 else "[0:v]"
        filters.append(f"{v}trim=start={start:.3f}:end={end:.3f},setpts=PTS-STARTPTS[v{i}]")
        if audio:
            a = f"[ai{i}]" if n > 1 else "[0:a]"
            filters.append(f"{a}atrim=start={start:.3f}:end={end:.3f},asetpts=PTS-STARTPTS[a{i}]")
    if n > 1:
        inputs = "".join(f"[v{i}]" + (f"[a{i}]" if audio else "") for i in range(n))
        filters.append(f"{inputs}concat=n={n}:v=1:a={int(audio)}[vout]" + ("[aout]" if audio else ""))
        video_map, audio_map = "[vout]", "[aout]"
    else:
        video_map, audio_map = "[v0]", "[a0]"
    cmd = [ffmpeg, "-nostdin", "-v", "error", "-y", "-protocol_whitelist", "file,pipe", "-i", str(source),
           "-filter_complex", ";".join(filters), "-map", video_map]
    if audio:
        cmd += ["-map", audio_map, "-c:a", "aac", "-b:a", "160k"]
    cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(output)]
    subprocess.run(cmd, check=True, capture_output=True, timeout=6*3600)
