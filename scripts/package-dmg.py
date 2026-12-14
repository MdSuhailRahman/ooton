"""Build the HFS+ Finder installer from the signed archive without mounting a volume."""
import ctypes
from collections import defaultdict
import json
import mmap
import os
from pathlib import Path
import plistlib
import shutil
import stat
from struct import pack, pack_into, unpack_from
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = json.loads((ROOT / 'package.json').read_text())
DMG = PACKAGE['build']['dmg']
IMAGE_FILE = 'dmg-background.png'


def background_alias(volume_date=0, parent=0, target=0, file_date=0, volume_utc=None):
    # Carbon Alias v2. Finder can resolve either by catalog IDs or the volume-relative path.
    alias = bytearray(150)
    volume = DMG['title'].encode()
    name = IMAGE_FILE.encode()
    volume_utc = volume_date if volume_utc is None else volume_utc
    # The legacy fields use local HFS time. The high-precision tags use UTC.
    pack_into('>HH28pI2sHI64pII', alias, 6, 2, 0, volume, volume_date, b'H+', 5,
              parent, name, target, file_date + volume_date - volume_utc)
    # This alias is relative to the mounted volume, with no source directory.
    pack_into('>hh', alias, 130, -1, -1)
    def unicode_name(value):
        return pack('>H', len(value)) + value.encode('utf-16be')
    for tag, data in [(0, b'.background'), (16, pack('>Q', volume_utc << 16)),
                      (17, pack('>Q', file_date << 16)), (1, pack('>I', parent)),
                      (2, volume + b':.background:\x00' + name),
                      (14, unicode_name(IMAGE_FILE)), (15, unicode_name(DMG['title'])),
                      (18, b'/.background/' + name), (19, b'/Volumes/' + volume)]:
        alias.extend(pack('>hH', tag, len(data)) + data + bytes(len(data) % 2))
    alias.extend(pack('>hH', -1, 0))
    pack_into('>H', alias, 4, len(alias))
    return bytes(alias)


def background_bookmark(alias):
    # Ask macOS to wrap the portable volume alias. Generating a plain NSURL
    # bookmark for a build directory would encode that machine's disk paths.
    cf = ctypes.CDLL('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
    pointer = ctypes.c_void_p
    def function(name, result, *arguments):
        fn = getattr(cf, name)
        fn.argtypes, fn.restype = arguments, result
        return fn

    make_data = function('CFDataCreate', pointer, pointer, ctypes.c_char_p, ctypes.c_long)
    convert = function('CFURLCreateBookmarkDataFromAliasRecord', pointer, pointer, pointer)
    data_bytes = function('CFDataGetBytePtr', pointer, pointer)
    data_length = function('CFDataGetLength', ctypes.c_long, pointer)
    release = function('CFRelease', None, pointer)
    raw = make_data(None, alias, len(alias))
    if not raw:
        raise ValueError('Could not allocate the Finder background alias')
    bookmark = None
    try:
        bookmark = convert(None, raw)
        if not bookmark:
            raise ValueError('CoreFoundation could not create the Finder background bookmark')
        return ctypes.string_at(data_bytes(bookmark), data_length(bookmark))
    finally:
        if bookmark:
            release(bookmark)
        release(raw)


def finder_store(alias):
    bookmark = background_bookmark(alias)
    width, height = (DMG['window'][k] for k in ('width', 'height'))
    window = dict(WindowBounds='{{100, 100}, {%d, %d}}' % (width, height),
                  ShowStatusBar=False, ShowToolbar=False, ShowTabView=False,
                  ShowSidebar=False, ContainerShowSidebar=False, ShowPathbar=False)
    # Finder's on-disk key is spelled "Boomark" (its ObjC accessors use "Bookmark").
    icons = dict(viewOptionsVersion=1, backgroundType=2, backgroundImageAlias=alias,
                 backgroundImageBoomark=bookmark, backgroundColorRed=0.055,
                 backgroundColorGreen=0.055, backgroundColorBlue=0.055,
                 iconSize=float(DMG['iconSize']), textSize=float(DMG['iconTextSize']),
                 arrangeBy='none', gridSpacing=100., gridOffsetX=0., gridOffsetY=0.,
                 labelOnBottom=True, showIconPreview=True, showItemInfo=False,
                 scrollPositionX=0., scrollPositionY=0.)
    def binary(data):
        return plistlib.dumps(data, fmt=plistlib.FMT_BINARY)
    # Finder draws picture backgrounds in Icon View. icvl sets the initial
    # window view even when the user's usual Finder view is List or Columns.
    entries = [('.', b'bwsp', b'blob', binary(window)), ('.', b'icvl', b'type', b'icnv'),
               ('.', b'icvp', b'blob', binary(icons)), ('.', b'pBBk', b'blob', bookmark),
               ('.', b'vSrn', b'long', pack('>I', 1)), ('.', b'vstl', b'type', b'icnv')]
    for icon in DMG['contents']:
        name = Path(icon['path']).name if icon['type'] == 'link' else 'OOton.app'
        entries.append((name, b'Iloc', b'blob', pack('>II8s', icon['x'], icon['y'], bytes.fromhex('ffffffffffff0000'))))
    leaf = bytearray(pack('>II', 0, len(entries)))
    for name, code, typ, value in sorted(entries, key=lambda e: (e[0].casefold(), e[1])):
        leaf.extend(pack('>I', len(name)) + name.encode('utf-16be') + code + typ)
        if typ == b'blob':
            leaf.extend(pack('>I', len(value)))
        leaf.extend(value)
    if len(leaf) > 4096:
        raise ValueError('Finder layout exceeds the single B-tree leaf')
    # Fixed-size Buddy allocator: block 0 is its table; 1 the tree header; 2 the leaf.
    table = bytearray(pack('>5I', 3, 0, 2048 | 11, 64 | 5, 4096 | 12) + bytes(253 * 4))
    table.extend(pack('>IB4sI', 1, 4, b'DSDB', 1))
    for power in range(32):
        free = [32, 96] if power == 5 else [1 << power] if power in (*range(7, 11), *range(13, 31)) else []
        table.extend(pack('>I', len(free)) + b''.join(pack('>I', x) for x in free))
    store = bytearray(8196)
    pack_into('>I4sIII', store, 0, 1, b'Bud1', 2048, 2048, 2048)
    pack_into('>IIIII', store, 68, 2, 0, len(entries), 1, 4096)
    store[2052:2052+len(table)] = table
    store[4100:4100+len(leaf)] = leaf
    return bytes(store)


def catalog_record(disk, parent, name, record_type):
    encoded = name.encode('utf-16be')
    key = pack('>HIH', 6 + len(encoded), parent, len(encoded) // 2) + encoded
    location = disk.find(key + pack('>H', record_type))
    if location < 0:
        raise ValueError(f'Missing installer catalog entry: {name!r} in directory {parent}')
    return location + len(key)


def clean_bundle_finder_info(disk, header, block_size):
    # makehybrid sets every item's Finder icon location to (-1, -1) and sets
    # the alias bit on symlinks. HFS exposes these bits as com.apple.FinderInfo.
    # A normal Finder/ditto install then copies the xattr into the signed app.
    volume_start = header - 1024
    fork_size = unpack_from('>Q', disk, header + 272)[0]
    extents = []
    for i in range(8):
        start, count = unpack_from('>II', disk, header + 288 + 8 * i)
        if count:
            extents.append((volume_start + start * block_size, count * block_size))
    catalog = bytearray(b''.join(disk[start:start + size] for start, size in extents))
    if len(catalog) < fork_size:
        raise ValueError('Installer catalog has unsupported overflow extents')

    # HFS+ catalog leaf nodes contain a key (parent CNID and name) followed
    # by the file/folder record. Thread records do not contain FinderInfo.
    node_size = unpack_from('>H', catalog, 32)[0]
    leaf = unpack_from('>I', catalog, 24)[0]
    children = defaultdict(list)
    records = {}
    while leaf:
        node = leaf * node_size
        count = unpack_from('>H', catalog, node + 10)[0]
        for slot in range(count):
            key = node + unpack_from('>H', catalog, node + node_size - 2 * (slot + 1))[0]
            length, parent = unpack_from('>HI', catalog, key)
            record = key + 2 + length
            if unpack_from('>H', catalog, record)[0] in (1, 2):
                cnid = unpack_from('>I', catalog, record + 8)[0]
                children[parent].append(cnid)
                records[cnid] = record
        leaf = unpack_from('>I', catalog, node)[0]

    app = catalog_record(disk, 2, 'OOton.app', 1)
    pending = [unpack_from('>I', disk, app + 8)[0]]
    while pending:
        cnid = pending.pop()
        record = records[cnid]
        info = record + 48
        if catalog[info + 10:info + 14] == b'\xff' * 4:
            catalog[info + 10:info + 14] = bytes(4)
        mode = unpack_from('>H', catalog, record + 42)[0]
        if stat.S_ISLNK(mode):
            # HFS requires the 'slnk'/'rhap' codes and BSD link mode. Keep both.
            catalog[info + 8] &= 0x7f
        pending.extend(children[cnid])

    offset = 0
    for start, size in extents:
        disk[start:start + size] = catalog[offset:offset + size]
        offset += size


def bind_background(raw_image, store, artwork):
    # makehybrid assigns the volume's creation date and catalog IDs. Bind the
    # already allocated, fixed-size Alias before adding UDZO block checksums.
    with raw_image.open('r+b') as file, mmap.mmap(file.fileno(), 0) as disk:
        header = next(i for i in range(1024, min(1048576,len(disk)), 512)
                      if disk[i:i+4] == b'H+\x00\x04')
        volume_date = unpack_from('>I', disk, header + 16)[0]
        block_size = unpack_from('>I', disk, header + 40)[0]
        clean_bundle_finder_info(disk, header, block_size)
        def file_offset(record, expected):
            size = unpack_from('>Q', disk, record + 88)[0]
            start, count = unpack_from('>II', disk, record + 104)
            offset = header - 1024 + start * block_size
            if (size != len(expected) or count * block_size < size or
                    disk[offset:offset + size] != expected):
                raise ValueError('Installer file does not match its HFS+ catalog entry')
            return offset

        root = 2  # HFS+ root directory CNID
        folder = catalog_record(disk, root, '.background', 1)
        parent = unpack_from('>I', disk, folder + 8)[0]
        picture = catalog_record(disk, parent, IMAGE_FILE, 2)
        file_offset(picture, artwork)
        target, created = unpack_from('>II', disk, picture + 8)
        loc = file_offset(catalog_record(disk, root, '.DS_Store', 2), store)
        volume_record = catalog_record(disk, 1, DMG['title'], 1)
        volume_utc = unpack_from('>I', disk, volume_record + 12)[0]
        final = finder_store(background_alias(volume_date, parent, target, created, volume_utc))
        disk[loc:loc+len(final)] = final
        disk.flush()
        if disk[loc:loc+len(final)] != final:
            raise ValueError('Finder layout verification failed')


def run(*args):
    subprocess.run([os.fspath(v) for v in args], check=True)


def main():
    archive = Path(os.environ.get('DEEPSEARCH_RELEASE_DIR', ROOT / 'release')) / 'OOton-mac-arm64.zip'
    output = Path(sys.argv[1]) if len(sys.argv)>1 else ROOT / 'release' / DMG['artifactName'].replace('${version}', PACKAGE['version'])
    output = output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    art = ROOT / DMG['background']
    with tempfile.TemporaryDirectory(prefix='ooton-finder-') as tmp:
        stage = Path(tmp)
        vol = stage / 'volume'
        vol.mkdir()
        run('unzip', '-q', archive, '-d', vol)
        run('codesign', '--verify', '--deep', '--strict', vol / 'OOton.app')
        (vol / 'Applications').symlink_to('/Applications')
        (vol / '.background').mkdir()
        artwork = art.read_bytes()
        (vol / '.background' / IMAGE_FILE).write_bytes(artwork)
        store = finder_store(background_alias())
        (vol / '.DS_Store').write_bytes(store)
        raw = stage / 'layout.dmg'
        run('hdiutil', 'makehybrid', '-hfs', '-hfs-volume-name', DMG['title'], '-hfs-openfolder', vol, '-o', raw, vol)
        bind_background(raw, store, artwork)
        final = stage / output.name
        run('hdiutil', 'convert', raw, '-format', DMG['format'], '-o', final)
        identity = os.environ.get('DEEPSEARCH_SIGN_IDENTITY') or '-'
        notary = os.environ.get('OOTON_NOTARY_PROFILE')
        run('codesign', '--force', '--sign', identity, '--timestamp' if identity != '-' else '--timestamp=none', final)
        if notary:
            if identity == '-':
                raise ValueError('Notarization requires a Developer ID signature.')
            run('xcrun', 'notarytool', 'submit', final, '--keychain-profile', notary, '--wait')
            run('xcrun', 'stapler', 'staple', final)
            run('xcrun', 'stapler', 'validate', final)
        run('codesign', '--verify', '--strict', '--verbose=2', final)
        run('hdiutil', 'verify', final)
        # Stage away from iCloud/Finder metadata, then publish atomically on the destination filesystem.
        with tempfile.NamedTemporaryFile(dir=output.parent, prefix='.publish-', delete=False) as dest:
            pending = Path(dest.name)
        try:
            shutil.copyfile(final, pending)
            pending.chmod(0o644)
            os.replace(pending, output)
        finally:
            pending.unlink(missing_ok=True)
    print(output)


if __name__ == '__main__':
    main()
