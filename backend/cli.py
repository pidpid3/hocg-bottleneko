from __future__ import annotations

import argparse
import asyncio
import json

from backend.drive_sync import drive_sync
from backend.meta_sync import compute_meta_summary, sync_banlist, sync_tournaments
from backend.official_sync import import_community_translations, sync_official_all
from backend.scraper import RateLimitError, YuyuTeiScraper
from backend.storage import storage
from backend.translator import CardTranslator, fix_member_translations


async def _cmd_sync_official(do_translate: bool) -> None:
    off_res = await sync_official_all(
        storage, progress=lambda ph, c, t, msg: print(f"[{ph}] {msg}", flush=True)
    )
    print("OFFICIAL_SUMMARY:", json.dumps(off_res, ensure_ascii=False), flush=True)

    comm_res = import_community_translations(storage)
    print("COMMUNITY_TR_SUMMARY:", json.dumps(comm_res, ensure_ascii=False), flush=True)

    if do_translate:
        tr = CardTranslator(storage)
        specs = list(storage.load_card_specs().values())
        tr_res = await tr.translate_specs(
            specs,
            progress=lambda c, t, msg: print(f"[translate] {msg}", flush=True),
        )
        print("TRANSLATE_SUMMARY:", json.dumps(tr_res, ensure_ascii=False), flush=True)


async def _cmd_sync_all(mode: str, do_translate: bool, slugs: list[str] | None) -> None:
    if mode == "full":
        await _cmd_sync_official(do_translate=do_translate)
    scraper = YuyuTeiScraper(storage, concurrency=1, delay_seconds=2.0)
    try:
        res = await scraper.sync_all(
            mode="prices_only",
            slugs=slugs,
            progress=lambda ph, c, t, msg: print(f"[{ph}] {msg}", flush=True),
        )
        print(
            "PRICE_SUMMARY:",
            json.dumps({k: v for k, v in res.items() if k != "details"}, ensure_ascii=False),
            flush=True,
        )
    except (RateLimitError, RuntimeError) as exc:
        print(f"[yuyutei_skipped] {exc}", flush=True)


async def _cmd_sync_set(slug: str, mode: str, do_translate: bool) -> None:
    scraper = YuyuTeiScraper(storage)
    res = await scraper.sync_set(
        slug,
        mode=mode,
        progress=lambda ph, c, t, msg: print(f"[{ph}] {msg}", flush=True),
    )
    print("SCRAPE_SET:", json.dumps(res, ensure_ascii=False), flush=True)
    if do_translate and mode == "full":
        sd = storage.load_set(slug)
        if sd:
            specs_map = storage.load_card_specs()
            cids = list(dict.fromkeys(v.card_id for v in sd.variants))
            target = [specs_map[c] for c in cids if c in specs_map]
            tr = CardTranslator(storage)
            tr_res = await tr.translate_specs(
                target,
                progress=lambda c, t, msg: print(f"[translate] {msg}", flush=True),
            )
            print("TRANSLATE_SET:", json.dumps(tr_res, ensure_ascii=False), flush=True)


async def _cmd_translate(force: bool) -> None:
    tr = CardTranslator(storage)
    specs = list(storage.load_card_specs().values())
    tr_res = await tr.translate_specs(
        specs,
        force=force,
        progress=lambda c, t, msg: print(f"[translate] {msg}", flush=True),
    )
    print("TRANSLATE_SUMMARY:", json.dumps(tr_res, ensure_ascii=False), flush=True)


async def _cmd_sync_meta(
    max_pages: int, max_new_details: int, max_new_decks: int, include_community: bool
) -> None:
    try:
        bl = sync_banlist(storage)
        print(
            "BANLIST_SUMMARY:",
            json.dumps(
                {
                    "effective_date": bl.get("effective_date"),
                    "forbidden": len(bl.get("forbidden", [])),
                    "limited": len(bl.get("limited", [])),
                },
                ensure_ascii=False,
            ),
            flush=True,
        )
    except Exception as exc:
        print(f"[banlist_skipped] {exc}", flush=True)

    try:
        mt = await sync_tournaments(
            storage,
            max_pages=max_pages,
            max_new_details=max_new_details,
            max_new_decks=max_new_decks,
            include_community=include_community,
            progress=lambda ph, c, t, msg: print(f"[{ph}] {msg}", flush=True),
        )
        print("META_SUMMARY:", json.dumps(mt, ensure_ascii=False), flush=True)
    except Exception as exc:
        print(f"[meta_skipped] {exc}", flush=True)
        compute_meta_summary(storage)


def main() -> None:
    parser = argparse.ArgumentParser(description="HoloPrism 虹光牌譜 CLI")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_off = sub.add_parser("sync-official")
    p_off.add_argument("--translate", action="store_true")

    p_meta = sub.add_parser("sync-meta")
    p_meta.add_argument("--max-pages", type=int, default=4)
    p_meta.add_argument("--max-details", type=int, default=80)
    p_meta.add_argument("--max-decks", type=int, default=40)
    p_meta.add_argument("--include-community", action="store_true")

    sub.add_parser("fix-names")

    p_all = sub.add_parser("sync-all")
    p_all.add_argument("--prices-only", action="store_true")
    p_all.add_argument("--translate", action="store_true")
    p_all.add_argument("--slugs", nargs="*", default=None)

    p_set = sub.add_parser("sync-set")
    p_set.add_argument("slug")
    p_set.add_argument("--prices-only", action="store_true")
    p_set.add_argument("--translate", action="store_true")

    sub.add_parser("refresh-prices")

    p_tr = sub.add_parser("translate")
    p_tr.add_argument("--force", action="store_true")

    p_push = sub.add_parser("drive-push")
    p_push.add_argument("--force", action="store_true")

    sub.add_parser("drive-pull")

    args = parser.parse_args()
    if args.cmd == "sync-official":
        asyncio.run(_cmd_sync_official(args.translate))
    elif args.cmd == "sync-meta":
        asyncio.run(
            _cmd_sync_meta(
                args.max_pages, args.max_details, args.max_decks, args.include_community
            )
        )
    elif args.cmd == "fix-names":
        print(json.dumps(fix_member_translations(storage), ensure_ascii=False, indent=2))
    elif args.cmd == "sync-all":
        asyncio.run(_cmd_sync_all("prices_only" if args.prices_only else "full", args.translate, args.slugs))
    elif args.cmd == "sync-set":
        asyncio.run(_cmd_sync_set(args.slug, "prices_only" if args.prices_only else "full", args.translate))
    elif args.cmd == "refresh-prices":
        asyncio.run(_cmd_sync_all("prices_only", False, None))
    elif args.cmd == "translate":
        asyncio.run(_cmd_translate(args.force))
    elif args.cmd == "drive-push":
        print(json.dumps(drive_sync.push_to_drive(force=args.force), ensure_ascii=False, indent=2))
    elif args.cmd == "drive-pull":
        print(json.dumps(drive_sync.pull_from_drive(), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
