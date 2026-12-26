"""Optional, run once before serving Wormy. Python 3.9+."""
import hashlib
import io
from pathlib import Path
import tarfile
import tempfile
from urllib.request import urlopen

commit = '187c96002d2d372bbda6820a3cc6f713dfbbb21f'
digest = 'd4eee5ee9cdcea866702f9bf61327f1c038b5b52358435fc5400e743611f351c'
root = Path(__file__).resolve().parents[1] / 'controller-plus'
dest = root / '0.34.7'
if dest.exists():
    raise SystemExit('Already installed. Move the previous copy before reinstalling.')
url = 'https://codeload.github.com/controller-plus/sdk/tar.gz/' + commit
with urlopen(url, timeout=60) as response:
    data = response.read(40000000)
if hashlib.sha256(data).hexdigest() != digest:
    raise SystemExit('Unexpected SDK archive. Check upstream before changing the pin.')

root.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=root) as tmp:
    stage = Path(tmp) / 'sdk'
    (stage / 'src').mkdir(parents=True)
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        prefix = 'sdk-' + commit + '/'
        for entry in archive:
            path = entry.name.removeprefix(prefix)
            if entry.isfile() and (path == 'LICENSE.md' or
                    (Path(path).parent == Path('src') and path.endswith('.mjs'))):
                (stage / path).write_bytes(archive.extractfile(entry).read())
    if not (stage / 'src/relay-host.mjs').is_file():
        raise SystemExit('Missing relay host')
    stage.rename(dest)
