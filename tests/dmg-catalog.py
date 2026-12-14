"""Exercise the installer metadata cleanup against a real makehybrid HFS+ image."""
import mmap
from pathlib import Path
import runpy
import stat
from struct import unpack_from
import subprocess
import tempfile

packager = runpy.run_path('scripts/package-dmg.py')
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp) / 'volume'
    app = root / 'OOton.app'
    folder = app / 'Contents'
    folder.mkdir(parents=True)
    (folder / 'File').write_bytes(b'signed contents')
    (folder / 'Link').symlink_to('File')
    (root / 'Outside').write_bytes(b'outside')
    image = Path(tmp) / 'layout.dmg'
    subprocess.run(['hdiutil', 'makehybrid', '-hfs', '-hfs-volume-name', 'OOton',
                    '-o', image, root], check=True, capture_output=True)
    with image.open('r+b') as fd, mmap.mmap(fd.fileno(), 0) as disk:
        header = next(p for p in range(1024, len(disk), 512) if disk[p:p+4] == b'H+\x00\x04')
        block_size = unpack_from('>I', disk, header + 40)[0]
        def record(parent, name, kind):
            return packager['catalog_record'](disk, parent, name, kind)
        def cnid(rec):
            return unpack_from('>I', disk, rec + 8)[0]
        def info(rec):
            return disk[rec + 48:rec + 80]
        bundle = record(2, 'OOton.app', 1)
        contents = record(cnid(bundle), 'Contents', 1)
        file = record(cnid(contents), 'File', 2)
        link = record(cnid(contents), 'Link', 2)
        outside = record(2, 'Outside', 2)
        before = info(outside)
        assert stat.S_ISLNK(unpack_from('>H', disk, link + 42)[0])
        original_link_type = info(link)[:8]
        packager['clean_bundle_finder_info'](disk, header, block_size)
        assert all(info(rec) == bytes(32) for rec in (bundle, contents, file))
        assert original_link_type == b'slnkrhap'
        assert info(link) == original_link_type + bytes(24)
        assert stat.S_ISLNK(unpack_from('>H', disk, link + 42)[0])
        assert info(outside) == before
