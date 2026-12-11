#!/usr/bin/env python3
import json
import sys


def semver(tag):
    if not tag.startswith("DEV-"):
        return None
    parts = tag[4:].split(".")
    if len(parts) != 3 or not all(part.isdigit() for part in parts):
        return None
    return tuple(int(part) for part in parts)


try:
    payload = json.load(sys.stdin)
except json.JSONDecodeError as error:
    print(f"Invalid registry JSON: {error}", file=sys.stderr)
    sys.exit(1)

matches = [(semver(tag), tag) for tag in (payload.get("tags") or [])]
matches = [match for match in matches if match[0] is not None]
if not matches:
    print("NO_DEV_TAG")
else:
    print(max(matches)[1])
