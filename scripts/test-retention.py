"""Exercise retention on disposable, fabricated files; never on /backups."""
import datetime
import os
import pathlib
import subprocess
import tempfile

with tempfile.TemporaryDirectory(prefix='radar-retention-test-') as temporary:
    root = pathlib.Path(temporary)
    now = datetime.datetime(2026, 11, 25, 3)
    for days in range(400):
        stamp = (now - datetime.timedelta(days=days)).strftime('%Y%m%dT%H%M%SZ')
        archive = root / ('radar-' + stamp + '.dump.age')
        archive.write_text('fictitious encrypted archive')
        archive.with_name(archive.name + '.sha256').write_text('fictitious checksum')
    unrelated = root / 'corporate-not-a-backup.txt'
    unrelated.write_text('must remain')
    link = root / 'radar-20200101T030000Z.dump.age'
    link.symlink_to(unrelated)
    subprocess.run(['python3', '/opt/radar/retention.py', str(root)], check=True,
                   env={**os.environ, 'BACKUP_DAILY': '7', 'BACKUP_WEEKLY': '4', 'BACKUP_MONTHLY': '3'})
    assert unrelated.read_text() == 'must remain' and link.is_symlink()
    for days in range(7):
        name = 'radar-' + (now - datetime.timedelta(days=days)).strftime('%Y%m%dT%H%M%SZ') + '.dump.age'
        assert (root / name).is_file() and (root / (name + '.sha256')).is_file()
    archives = [path for path in root.glob('*.dump.age') if not path.is_symlink()]
    assert 7 <= len(archives) <= 14
    assert len({path.name[6:12] for path in archives}) == 3
    print('Retention: recent recovery points, monthly copies, checksums and unrelated files preserved')
