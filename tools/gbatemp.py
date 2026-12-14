#!/usr/bin/env python3
"""Tier B GBAtemp helper.

The Node refresh path uses the forum RSS, which needs no browser. This helper
is for full thread HTML when curl_cffi is available. It is not required for CI.

Usage:
  python3 tools/gbatemp.py --rss
  python3 tools/gbatemp.py --thread https://gbatemp.net/threads/...
"""

from __future__ import annotations

import argparse
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

RSS_URL = "https://gbatemp.net/forums/nintendo-switch-2.776/index.rss"


def fetch(url: str) -> str:
    try:
        from curl_cffi import requests
    except ImportError as exc:  # pragma: no cover - environment-specific
        raise SystemExit(
            "curl_cffi is not installed. Run: pip install -r requirements.txt"
        ) from exc
    response = requests.get(url, impersonate="chrome", timeout=40)
    response.raise_for_status()
    return response.text


def parse_rss(xml: str) -> list[dict[str, str]]:
    root = ET.fromstring(xml)
    items = []
    for item in root.findall("./channel/item"):
        items.append(
            {
                "title": (item.findtext("title") or "").strip(),
                "link": (item.findtext("link") or "").strip(),
                "date": (item.findtext("pubDate") or "").strip(),
                "description": (item.findtext("description") or "").strip(),
            }
        )
    return items


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--rss", action="store_true", help="read the Switch 2 forum RSS")
    parser.add_argument("--thread", action="append", default=[], help="fetch a thread URL")
    parser.add_argument("--out", default=".cache/gbatemp.json")
    args = parser.parse_args()

    payload: dict[str, object] = {"rss": [], "threads": {}}
    if args.rss or not args.thread:
        payload["rss"] = parse_rss(fetch(RSS_URL))
    for url in args.thread:
        payload["threads"][url] = fetch(url)

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {out} ({len(payload['rss'])} RSS items, {len(payload['threads'])} threads)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
