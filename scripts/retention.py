"""GFS retention; only explicitly approved, validated backup filenames are eligible."""
import datetime
import os
import pathlib
import re
import sys

root = pathlib.Path(sys.argv[1]).resolve(strict=True)
counts = [int(os.environ.get(key, default)) for key, default in
          [('BACKUP_DAILY', '7'), ('BACKUP_WEEKLY', '4'), ('BACKUP_MONTHLY', '3')]]
if any(value < 1 or value > 3660 for value in counts):
    raise ValueError('Invalid retention')
items = []
for path in root.iterdir():
    match = re.fullmatch(r'radar-(\d{8}T\d{6}Z)\.dump\.age', path.name)
    if match and path.is_file() and not path.is_symlink():
        items.append((datetime.datetime.strptime(match[1], '%Y%m%dT%H%M%SZ'), path))
items.sort(reverse=True)
keep = set()
for count, pattern in zip(counts, ['%Y%m%d', '%G%V', '%Y%m']):
    groups = set()
    for instant, path in items:
        group = instant.strftime(pattern)
        if group not in groups and len(groups) < count:
            groups.add(group)
            keep.add(path)
for _, path in items:
    if path not in keep and path.parent == root:
        checksum = path.with_name(path.name + '.sha256')
        path.unlink()
        if checksum.is_file() and not checksum.is_symlink():
            checksum.unlink()
