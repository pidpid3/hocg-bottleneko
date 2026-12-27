from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any, Optional

from backend.storage import Storage, now_iso, storage as default_storage

DRIVE_FOLDER_NAME = "HOCG-BottleNeko"

# Explicitly NEVER upload settings.json (contains local API keys) or .drive_state.json
SYNC_FILENAMES = [
    "manifest.json",
    "sets_bundle.json",
    "card_specs.json",
    "translations.json",
    "glossary.json",
    "decks.json",
    "price_history.json",
    "banlist.json",
    "meta_events.json",
    "meta_decks.json",
    "meta_summary.json",
]


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _run_gdrive(args: list[str], timeout: int = 120) -> subprocess.CompletedProcess[str]:
    exe = shutil.which("gdrive") or "gdrive"
    cmd = [exe, *args]
    return subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )


class DriveSync:
    def __init__(self, store: Optional[Storage] = None):
        self.store = store or default_storage

    def _ensure_folder(self) -> str:
        state = self.store.load_drive_state()
        folder_id = state.get("folder_id")
        if folder_id:
            chk = _run_gdrive(["readonly", "info", folder_id, "--json"])
            if chk.returncode == 0:
                return folder_id

        # Search existing folder by exact name
        sr = _run_gdrive(
            ["readonly", "search", "--name-exact", DRIVE_FOLDER_NAME, "--type", "folder", "--json"]
        )
        if sr.returncode == 0 and sr.stdout.strip():
            try:
                parsed = json.loads(sr.stdout)
                items = parsed if isinstance(parsed, list) else parsed.get("files", [])
                for it in items:
                    if it.get("name") == DRIVE_FOLDER_NAME and not it.get("trashed"):
                        fid = it["id"]
                        state["folder_id"] = fid
                        self.store.save_drive_state(state)
                        return fid
            except Exception:
                pass

        # Create private folder in Drive root (NEVER call share)
        mk = _run_gdrive(["mutate", "mkdir", DRIVE_FOLDER_NAME, "--json"])
        if mk.returncode != 0:
            raise RuntimeError(f"無法建立 Google Drive 資料夾：{mk.stderr or mk.stdout}")
        fid = None
        try:
            parsed = json.loads(mk.stdout)
            fid = parsed.get("id") or parsed.get("file", {}).get("id")
        except Exception:
            m_id = re.search(r"ID:\s*([A-Za-z0-9_-]+)", mk.stdout)
            if m_id:
                fid = m_id.group(1)
        if not fid:
            # Fallback: search again
            sr2 = _run_gdrive(
                ["readonly", "search", "--name-exact", DRIVE_FOLDER_NAME, "--type", "folder", "--json"]
            )
            items = json.loads(sr2.stdout)
            if isinstance(items, dict):
                items = items.get("files", [])
            fid = items[0]["id"]
        state["folder_id"] = fid
        self.store.save_drive_state(state)
        return fid

    def _list_remote_files(self, folder_id: str) -> dict[str, dict[str, Any]]:
        res = _run_gdrive(["readonly", "ls", folder_id, "--json"])
        if res.returncode != 0:
            raise RuntimeError(f"無法讀取 Google Drive 資料夾：{res.stderr or res.stdout}")
        parsed = json.loads(res.stdout) if res.stdout.strip() else []
        items = parsed if isinstance(parsed, list) else parsed.get("files", [])
        return {it["name"]: it for it in items if it.get("name") and it.get("id")}

    def status(self) -> dict[str, Any]:
        state = self.store.load_drive_state()
        ver = _run_gdrive(["--version"])
        available = ver.returncode == 0
        folder_id = state.get("folder_id")
        folder_url = f"https://drive.google.com/drive/folders/{folder_id}" if folder_id else None
        return {
            "cli_available": available,
            "cli_version": ver.stdout.strip() if available else None,
            "folder_name": DRIVE_FOLDER_NAME,
            "folder_id": folder_id,
            "folder_url": folder_url,
            "last_push_at": state.get("last_push_at"),
            "last_pull_at": state.get("last_pull_at"),
            "synced_files": sorted(state.get("files", {}).keys()),
        }

    def push_to_drive(self, force: bool = False) -> dict[str, Any]:
        # Build fresh sets bundle so Drive holds 7 clean files
        self.store.build_sets_bundle()
        folder_id = self._ensure_folder()
        remote = self._list_remote_files(folder_id)
        state = self.store.load_drive_state()
        local_cache: dict[str, dict[str, str]] = state.get("files", {})

        uploaded: list[str] = []
        skipped: list[str] = []
        errors: list[dict[str, str]] = []

        for fname in SYNC_FILENAMES:
            fpath = self.store.data_dir / fname
            if not fpath.exists():
                continue
            digest = _sha256(fpath)
            cached = local_cache.get(fname, {})
            remote_item = remote.get(fname)
            if (
                not force
                and remote_item
                and cached.get("sha256") == digest
                and cached.get("id") == remote_item.get("id")
            ):
                skipped.append(fname)
                continue

            if remote_item:
                res = _run_gdrive(
                    [
                        "mutate",
                        "update",
                        remote_item["id"],
                        str(fpath),
                        "--mime-type",
                        "application/json",
                    ],
                    timeout=180,
                )
                fid = remote_item["id"]
            else:
                res = _run_gdrive(
                    [
                        "mutate",
                        "upload",
                        str(fpath),
                        "--parent",
                        folder_id,
                        "--mime-type",
                        "application/json",
                        "--json",
                    ],
                    timeout=180,
                )
                fid = None
                if res.returncode == 0 and res.stdout.strip():
                    try:
                        parsed = json.loads(res.stdout)
                        fid = parsed.get("id") or parsed.get("file", {}).get("id")
                    except Exception:
                        fid = None

            if res.returncode != 0:
                errors.append({"file": fname, "error": (res.stderr or res.stdout).strip()})
                continue

            if not fid:
                remote_after = self._list_remote_files(folder_id)
                fid = remote_after.get(fname, {}).get("id", "")

            local_cache[fname] = {"id": fid, "sha256": digest}
            uploaded.append(fname)

        ts = now_iso()
        state["folder_id"] = folder_id
        state["files"] = local_cache
        state["last_push_at"] = ts
        self.store.save_drive_state(state)

        return {
            "folder_name": DRIVE_FOLDER_NAME,
            "folder_id": folder_id,
            "folder_url": f"https://drive.google.com/drive/folders/{folder_id}",
            "uploaded": uploaded,
            "skipped": skipped,
            "errors": errors,
            "last_push_at": ts,
        }

    def pull_from_drive(self) -> dict[str, Any]:
        folder_id = self._ensure_folder()
        remote = self._list_remote_files(folder_id)
        downloaded: list[str] = []
        errors: list[dict[str, str]] = []

        # Preserve local manual translations during pull
        local_translations = self.store.load_translations()
        local_manuals = {
            cid: tr for cid, tr in local_translations.items() if tr.source == "manual"
        }

        state = self.store.load_drive_state()
        local_cache: dict[str, dict[str, str]] = state.get("files", {})

        for fname in SYNC_FILENAMES:
            it = remote.get(fname)
            if not it:
                continue
            target = self.store.data_dir / fname
            tmp = target.with_suffix(".dl.tmp")
            res = _run_gdrive(["readonly", "download", it["id"], "--out", str(tmp)], timeout=180)
            if res.returncode != 0:
                errors.append({"file": fname, "error": (res.stderr or res.stdout).strip()})
                if tmp.exists():
                    tmp.unlink()
                continue
            tmp.replace(target)
            local_cache[fname] = {"id": it["id"], "sha256": _sha256(target)}
            downloaded.append(fname)

        unpacked_sets = 0
        if (self.store.data_dir / "sets_bundle.json").exists():
            unpacked_sets = self.store.unpack_sets_bundle()

        # Re-merge newer local manual translations
        if local_manuals and "translations.json" in downloaded:
            remote_tr = self.store.load_translations()
            merged = False
            for cid, l_tr in local_manuals.items():
                r_tr = remote_tr.get(cid)
                if not r_tr or (
                    r_tr.source != "manual"
                    or (l_tr.updated_at or "") > (r_tr.updated_at or "")
                ):
                    remote_tr[cid] = l_tr
                    merged = True
            if merged:
                self.store.save_translations(remote_tr)

        ts = now_iso()
        state["folder_id"] = folder_id
        state["files"] = local_cache
        state["last_pull_at"] = ts
        self.store.save_drive_state(state)

        return {
            "folder_name": DRIVE_FOLDER_NAME,
            "folder_id": folder_id,
            "downloaded": downloaded,
            "unpacked_sets": unpacked_sets,
            "errors": errors,
            "last_pull_at": ts,
        }


drive_sync = DriveSync()
