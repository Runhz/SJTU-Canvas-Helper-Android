"""Restore the MIT OCW lecture media for the noncommercial demo before building.

Run python tools/demo-media/ocw.py with FFmpeg on PATH. The catalog identifies
the original instructor, term and course URL; captions, classroom frames and
Chinese guides in the OCW collection retain CC BY-NC-SA 4.0.
https://ocw.mit.edu/pages/privacy-and-terms-of-use/
"""
import hashlib
import json
import shutil
import subprocess
import tempfile
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEST = HERE.parents[1] / 'demo/public/media/ocw'


def digest(path):
    with path.open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest()


def restore(name, source):
    dest = DEST / name
    if dest.exists():
        if digest(dest) != source['sha256']:
            raise ValueError(f'Unexpected local content in {dest}')
        return
    with tempfile.TemporaryDirectory(dir=DEST) as folder:
        raw, movie = (Path(folder) / f for f in ('source.mp4', 'movie.mp4'))
        with urllib.request.urlopen(source['url'], timeout=90) as response, raw.open('wb') as out:
            shutil.copyfileobj(response, out)
        if digest(raw) != source['sourceSha256']:
            raise ValueError(f'Upstream file changed for {name}')
        subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-i', str(raw),
                        '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy',
                        '-movflags', '+faststart', str(movie)], check=True)
        if digest(movie) != source['sha256']:
            raise ValueError(f'Remux mismatch for {name}. Use FFmpeg 8.1.1 (Gyan full build).')
        movie.replace(dest)


if __name__ == '__main__':
    DEST.mkdir(parents=True, exist_ok=True)
    for filename, entry in json.loads((HERE/'downloads.json').read_text('utf8')).items():
        restore(filename, entry)
        print('Verified', filename)
