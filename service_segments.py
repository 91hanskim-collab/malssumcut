"""Heuristic service-order suggestions from timestamped Korean transcript segments."""
import re

LABELS = ("sermon", "praise", "prayer", "reading", "group_prayer", "benediction")
PATTERNS = {
    "sermon": [
        r"(오늘|이 시간|이제|함께|우리에게).{0,24}(말씀을? (함께 )?(나누|살펴|전하|보겠)|말씀을? 선포)",
        r"(설교|말씀)\s*(을|을 함께)?\s*(시작하|전하|나누겠|선포하)",
        r"(오늘의|오늘 주신|오늘 주시는|우리에게 주시는)\s*말씀",
    ],
    "praise": [
        r"(찬양|찬송)(을|으로|하며)?\s*(함께|드리겠|드리며|드립|하겠|부르|시작)",
        r"(함께|다 같이|다같이).{0,12}(찬양|찬송).{0,8}(드리|부르|합시다)",
        r"찬양팀.{0,12}(찬양|인도)",
    ],
    "prayer": [
        r"(대표|교회|예배)\s*기도\s*(를|로)?\s*(하겠|드리|드립|인도|부탁)",
        r"(기도를? 맡으신|기도 인도|기도해 주실).{0,20}(장로|집사|권사|목사)",
    ],
    "reading": [
        r"(성경\s*봉독|성경을 봉독|본문을 봉독|성경을 함께 읽)",
        r"(성경|본문).{0,15}(읽어 드리|읽겠습니다|봉독하)",
    ],
    "group_prayer": [
        r"(합심|통성|합동)\s*기도",
        r"(다 같이|다같이|함께).{0,12}기도(하겠습니다|드리겠습니다|합시다)",
    ],
    "benediction": [r"축도(로|를|하겠|해 주|하 )", r"축복의 기도(를|로)"],
}
COMPILED = {k: [re.compile(p) for p in v] for k, v in PATTERNS.items()}

def suggest(segments, duration):
    """Return conservative candidate ranges. Times are seconds in the original audio."""
    cues = sorted(({"start": max(0, float(s["start"])), "end": min(duration, float(s["end"])),
                    "text": str(s.get("text", "")).strip()} for s in segments
                   if s.get("text", "").strip() and float(s["end"]) > float(s["start"])),
                  key=lambda s: s["start"])
    anchors = []
    for cue in cues:
        # Whisper segments can contain several sentences and transitions.
        # Approximate sentence times within the segment using character positions.
        text = cue["text"]
        for sentence in re.finditer(r"[^.!?。！？]+[.!?。！？]?", text):
            phrase = sentence.group().strip()
            if not phrase:
                continue
            for label in ("group_prayer", "benediction", "reading", "prayer", "praise", "sermon"):
                if any(p.search(phrase) for p in COMPILED[label]):
                    if not anchors or anchors[-1]["label"] != label:
                        length = max(1, len(text))
                        span = cue["end"] - cue["start"]
                        start = cue["start"] + span * sentence.start() / length
                        end = cue["start"] + span * sentence.end() / length
                        anchors.append({"label": label, "start": start, "end": end, "text": phrase})
                    break
    result = {k: [] for k in LABELS}
    for i, anchor in enumerate(anchors):
        next_anchor = anchors[i + 1] if i + 1 < len(anchors) else None
        start = max(0, anchor["start"] - 2)
        stop = next_anchor["start"] if next_anchor else (cues[-1]["end"] if cues else anchor["end"])
        # Long pauses and instrumental sections can occur between spoken cues.
        # Keep the boundary editable and avoid extending beyond the source.
        end = min(duration, max(anchor["end"], stop - (1 if next_anchor else 0)))
        if end > start:
            result[anchor["label"]].append({"start": round(start, 2), "end": round(end, 2),
                "evidence": anchor["text"], "method": "spoken_transition"})
    return result
