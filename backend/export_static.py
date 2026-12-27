from __future__ import annotations

import json
import shutil
from pathlib import Path

from backend.storage import ROOT_DIR, storage

PUBLIC_DATA_DIR = ROOT_DIR / "frontend" / "public" / "data"


def _write_min_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


def export_static(out_dir: Path = PUBLIC_DATA_DIR) -> dict[str, int]:
    """Export public static JSON dataset into frontend/public/data/.

    Explicitly NEVER exports settings.json, .drive_state.json, or decks.json.
    """
    if out_dir.exists():
        shutil.rmtree(out_dir)
    sets_out = out_dir / "sets"
    sets_out.mkdir(parents=True, exist_ok=True)

    manifest = storage.load_manifest()
    _write_min_json(out_dir / "manifest.json", {"sets": [s.model_dump() for s in manifest]})

    specs = storage.load_card_specs()
    _write_min_json(out_dir / "card_specs.json", {k: v.model_dump() for k, v in specs.items()})

    translations = storage.load_translations()
    _write_min_json(
        out_dir / "translations.json", {k: v.model_dump() for k, v in translations.items()}
    )

    price_history = storage.load_price_history()
    _write_min_json(out_dir / "price_history.json", price_history)

    for extra_name in ("banlist.json", "meta_events.json", "meta_decks.json", "meta_summary.json"):
        src = storage.data_dir / extra_name
        if src.exists():
            _write_min_json(out_dir / extra_name, json.loads(src.read_text(encoding="utf-8")))

    all_sets = storage.load_all_sets_data()
    bundle = {}
    for slug, sd in all_sets.items():
        dumped = sd.model_dump()
        bundle[slug] = dumped
        _write_min_json(sets_out / f"{slug}.json", dumped)
    _write_min_json(out_dir / "sets_bundle.json", bundle)

    total_bytes = sum(p.stat().st_size for p in out_dir.rglob("*.json"))
    return {
        "sets": len(all_sets),
        "unique_cards": len(specs),
        "translations": len(translations),
        "total_kb": round(total_bytes / 1024),
    }


if __name__ == "__main__":
    summary = export_static()
    print("EXPORT_STATIC_OK:", json.dumps(summary, ensure_ascii=False))
