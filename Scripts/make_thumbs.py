#!/usr/bin/env python3
"""Builds the Pokedex thumbnail atlas (thumbs.bin) for all 386 species into
Resources/mons/.

upstream's tools/make_thumbs.py only knows the gen-1 151, so the thumbs.bin
it ships has no entry past #151 -- the dex grid then shows "?" instead of a
silhouette for every unseen gen 2-3 species. This wrapper reuses its frame
reader and shrinker over every species, taking each pNNN.bin from
Resources/mons/ first (where pack_normal_sprites.py writes gen 2-3) and from
upstream/tools/sdcard/mons/ otherwise (the gen-1 151).

  python Scripts/pack_normal_sprites.py 152 386   # first, for gen 2-3
  python Scripts/make_thumbs.py

A species with no sprite gets an empty entry (0x0, no palette); both the
web and the iOS reader treat that as "no thumbnail" and fall back as before.
Load the new Resources/mons/thumbs.bin with "Load sprites..." in the web
app, or copy it into the iOS app's mons folder, replacing the old one.

Resources/mons/ is gitignored -- the art is CC BY-NC fan work, fine to build
onto your own device, not fine to commit or redistribute. See README "Legal".
"""
import os
import re
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'upstream', 'tools'))

import make_thumbs  # noqa: E402

OUT_DIR = os.path.join(ROOT, 'Resources', 'mons')
SOURCES = [OUT_DIR, os.path.join(ROOT, 'upstream', 'tools', 'sdcard', 'mons')]
EMPTY = struct.pack('<3B', 0, 0, 0)


def dex_count():
    src = open(os.path.join(ROOT, 'upstream-expanded', 'dex.h'), encoding='utf-8').read()
    m = re.search(r'^#define DEX_COUNT\s+(\d+)', src, re.M)
    return int(m.group(1))


def sprite_path(dex):
    for d in SOURCES:
        path = os.path.join(d, f'p{dex:03d}.bin')
        if os.path.exists(path):
            return path
    return None


def thumb_blob(path):
    w, h, pal, data = make_thumbs.read_pmd_idle_frame0(path)
    nw, nh, npal, ndata = make_thumbs.shrink(w, h, pal, data)
    if len(npal) > 255:
        raise ValueError(f'palette of {len(npal)} colours')
    return struct.pack('<3B', nw, nh, len(npal)) + struct.pack(f'<{len(npal)}H', *npal) + ndata


def write_atlas(blobs, out):
    count = len(blobs)
    pos = 4 + 2 + 4 * count
    offsets = []
    for b in blobs:
        offsets.append(pos)
        pos += len(b)
    with open(out, 'wb') as f:
        f.write(b'TPTH')
        f.write(struct.pack('<H', count))
        f.write(struct.pack(f'<{count}I', *offsets))
        for b in blobs:
            f.write(b)
    return pos


def main():
    blobs, missing = [], []
    for dex in range(1, dex_count() + 1):
        path = sprite_path(dex)
        if path is None:
            missing.append(dex)
            blobs.append(EMPTY)
            continue
        try:
            blobs.append(thumb_blob(path))
        except ValueError as e:
            print(f'#{dex:03d}: {e}', flush=True)
            missing.append(dex)
            blobs.append(EMPTY)
    out = os.path.join(OUT_DIR, 'thumbs.bin')
    size = write_atlas(blobs, out)
    print(f'wrote {out}: {size / 1024:.0f} KB, {len(blobs) - len(missing)} of {len(blobs)} species')
    if missing:
        print('no sprite for: ' + ' '.join(str(n) for n in missing))


if __name__ == '__main__':
    main()
