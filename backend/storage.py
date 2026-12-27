from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from backend.models import (
    AppSettings,
    CardSpec,
    CardTranslation,
    Deck,
    SetData,
    SetSummary,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
SETS_DIR = DATA_DIR / "sets"

MANIFEST_PATH = DATA_DIR / "manifest.json"
CARD_SPECS_PATH = DATA_DIR / "card_specs.json"
TRANSLATIONS_PATH = DATA_DIR / "translations.json"
GLOSSARY_PATH = DATA_DIR / "glossary.json"
DECKS_PATH = DATA_DIR / "decks.json"
PRICE_HISTORY_PATH = DATA_DIR / "price_history.json"
SETTINGS_PATH = DATA_DIR / "settings.json"
SETS_BUNDLE_PATH = DATA_DIR / "sets_bundle.json"
DRIVE_STATE_PATH = DATA_DIR / ".drive_state.json"

_lock = threading.RLock()


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def today_str() -> str:
    return datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d")


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    SETS_DIR.mkdir(parents=True, exist_ok=True)


def _read_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        with path.open("r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def _write_json(path: Path, data: Any) -> None:
    ensure_dirs()
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    tmp.replace(path)


class Storage:
    def __init__(self, data_dir: Optional[Path] = None):
        if data_dir is not None:
            self.data_dir = Path(data_dir)
        else:
            self.data_dir = DATA_DIR
        self.sets_dir = self.data_dir / "sets"
        self.manifest_path = self.data_dir / "manifest.json"
        self.card_specs_path = self.data_dir / "card_specs.json"
        self.translations_path = self.data_dir / "translations.json"
        self.glossary_path = self.data_dir / "glossary.json"
        self.decks_path = self.data_dir / "decks.json"
        self.price_history_path = self.data_dir / "price_history.json"
        self.settings_path = self.data_dir / "settings.json"
        self.sets_bundle_path = self.data_dir / "sets_bundle.json"
        self.drive_state_path = self.data_dir / ".drive_state.json"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.sets_dir.mkdir(parents=True, exist_ok=True)

    # --- Manifest / Sets ---
    def load_manifest(self) -> list[SetSummary]:
        with _lock:
            raw = _read_json(self.manifest_path, {"sets": []})
            items = raw.get("sets", []) if isinstance(raw, dict) else raw
            return [SetSummary.model_validate(s) for s in items]

    def save_manifest(self, sets: list[SetSummary]) -> None:
        with _lock:
            _write_json(
                self.manifest_path,
                {
                    "updated_at": now_iso(),
                    "sets": [s.model_dump() for s in sets],
                },
            )

    def set_path(self, slug: str) -> Path:
        safe = slug.replace("/", "_").replace("\\", "_")
        return self.sets_dir / f"{safe}.json"

    def load_set(self, slug: str) -> Optional[SetData]:
        with _lock:
            p = self.set_path(slug)
            if not p.exists():
                return None
            return SetData.model_validate(_read_json(p, {}))

    def save_set(self, set_data: SetData) -> None:
        with _lock:
            _write_json(self.set_path(set_data.slug), set_data.model_dump())

    def load_all_sets_data(self) -> dict[str, SetData]:
        with _lock:
            result: dict[str, SetData] = {}
            for p in sorted(self.sets_dir.glob("*.json")):
                raw = _read_json(p, None)
                if raw and raw.get("slug"):
                    result[raw["slug"]] = SetData.model_validate(raw)
            return result

    def build_sets_bundle(self) -> Path:
        with _lock:
            bundle = {
                slug: sd.model_dump() for slug, sd in self.load_all_sets_data().items()
            }
            _write_json(self.sets_bundle_path, bundle)
            return self.sets_bundle_path

    def unpack_sets_bundle(self, bundle_path: Optional[Path] = None) -> int:
        with _lock:
            path = bundle_path or self.sets_bundle_path
            bundle = _read_json(path, {})
            count = 0
            for slug, raw in bundle.items():
                sd = SetData.model_validate(raw)
                _write_json(self.set_path(slug), sd.model_dump())
                count += 1
            return count

    # --- Card Specs ---
    def load_card_specs(self) -> dict[str, CardSpec]:
        with _lock:
            raw = _read_json(self.card_specs_path, {})
            return {k: CardSpec.model_validate(v) for k, v in raw.items()}

    def save_card_specs(self, specs: dict[str, CardSpec]) -> None:
        with _lock:
            _write_json(
                self.card_specs_path, {k: v.model_dump() for k, v in specs.items()}
            )

    def upsert_card_specs(self, updates: dict[str, CardSpec]) -> None:
        if not updates:
            return
        with _lock:
            specs = self.load_card_specs()
            specs.update(updates)
            self.save_card_specs(specs)

    # --- Translations ---
    def load_translations(self) -> dict[str, CardTranslation]:
        with _lock:
            raw = _read_json(self.translations_path, {})
            return {k: CardTranslation.model_validate(v) for k, v in raw.items()}

    def save_translations(self, translations: dict[str, CardTranslation]) -> None:
        with _lock:
            _write_json(
                self.translations_path,
                {k: v.model_dump() for k, v in translations.items()},
            )

    def upsert_translation(
        self, tr: CardTranslation, allow_overwrite_manual: bool = False
    ) -> bool:
        with _lock:
            translations = self.load_translations()
            existing = translations.get(tr.card_id)
            if existing and existing.source == "manual" and not allow_overwrite_manual:
                return False
            translations[tr.card_id] = tr
            self.save_translations(translations)
            return True

    # --- Glossary ---
    def load_glossary(self) -> dict[str, dict[str, str]]:
        from backend.glossary import default_glossary

        with _lock:
            if not self.glossary_path.exists():
                g = default_glossary()
                _write_json(self.glossary_path, g)
                return g
            raw = _read_json(self.glossary_path, {})
            base = default_glossary()
            for section in ("terms", "members", "tags", "sets", "card_types", "colors", "support_types"):
                merged = dict(base.get(section, {}))
                if isinstance(raw.get(section), dict):
                    merged.update(raw[section])
                base[section] = merged
            return base

    def save_glossary(self, glossary: dict[str, dict[str, str]]) -> None:
        with _lock:
            _write_json(self.glossary_path, glossary)

    # --- Decks ---
    def load_decks(self) -> list[Deck]:
        with _lock:
            raw = _read_json(self.decks_path, [])
            return [Deck.model_validate(d) for d in raw]

    def save_decks(self, decks: list[Deck]) -> None:
        with _lock:
            _write_json(self.decks_path, [d.model_dump() for d in decks])

    # --- Price History ---
    def load_price_history(self) -> dict[str, list[dict[str, Any]]]:
        with _lock:
            return _read_json(self.price_history_path, {})

    def record_price_snapshots(self, entries: list[tuple[str, str, int]]) -> None:
        """entries: list of (card_id, rarity, price_jpy)"""
        if not entries:
            return
        day = today_str()
        with _lock:
            hist = self.load_price_history()
            for card_id, rarity, price in entries:
                if price <= 0:
                    continue
                key = f"{card_id}|{rarity}"
                series = hist.setdefault(key, [])
                if series and series[-1].get("date") == day:
                    series[-1]["price"] = price
                else:
                    series.append({"date": day, "price": price})
                if len(series) > 120:
                    hist[key] = series[-120:]
            _write_json(self.price_history_path, hist)

    # --- Settings (LOCAL ONLY) ---
    def load_settings(self) -> AppSettings:
        with _lock:
            raw = _read_json(self.settings_path, {})
            return AppSettings.model_validate(raw)

    def save_settings(self, settings: AppSettings) -> None:
        with _lock:
            _write_json(self.settings_path, settings.model_dump())

    # --- Drive State (LOCAL ONLY) ---
    def load_drive_state(self) -> dict[str, Any]:
        with _lock:
            return _read_json(
                self.drive_state_path,
                {"folder_id": None, "files": {}, "last_push_at": None, "last_pull_at": None},
            )

    def save_drive_state(self, state: dict[str, Any]) -> None:
        with _lock:
            _write_json(self.drive_state_path, state)


storage = Storage()
