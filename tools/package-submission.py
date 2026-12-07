"""Create a reproducible submission without local credentials or prior project files."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib
import json

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / '임베디드_웹_관통PJT5_서울_21반_박민지_정다은.zip'
ROOT_FILES = ['README.md', 'package.json', 'package-lock.json', 'index.html', 'vite.config.js', 'firebase.json', 'config.example.js', '.gitignore']
SOURCE_DIRS = ['src', 'legacy', 'data', 'logs', 'public', 'dist', 'tests', 'tools', 'docs/screenshots']
CONFIG_PATHS = {'public/config.js', 'dist/config.js'}

def entries():
    selected = {ROOT / name for name in ROOT_FILES}
    for directory in SOURCE_DIRS:
        selected.update(path for path in (ROOT / directory).rglob('*') if path.is_file())
    for path in sorted(selected):
        relative = path.relative_to(ROOT)
        if any(part in {'node_modules', '__pycache__', '.firebase', '.git'} for part in relative.parts):
            continue
        if path.suffix in {'.zip', '.pdf', '.pyc'} or path.name.endswith('-debug.log'):
            continue
        if path.name == '.firebaserc' or (path.name.startswith('.env') and path.name != '.env.example'):
            continue
        name = relative.as_posix()
        yield name, (ROOT / 'config.example.js').read_bytes() if name in CONFIG_PATHS else path.read_bytes()

def main():
    required = ['README.md', 'src/App.vue', 'src/views/LogsView.vue', 'dist/index.html', 'docs/screenshots/19-mobile-charts.png']
    missing = [name for name in required if not (ROOT / name).is_file()]
    if missing:
        raise SystemExit(f'Required deliverables are missing: {missing}')
    with ZipFile(OUTPUT, 'w', ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in entries():
            archive.writestr(name, data)
    with ZipFile(OUTPUT) as archive:
        assert archive.testzip() is None
        names = archive.namelist()
        assert len(names) == len(set(names))
        assert all(name in names for name in required)
        assert all(not any(part in {'node_modules', 'tmp', '관통PJT4'} for part in Path(name).parts) for name in names)
        assert all(not name.endswith(('.zip', '.pdf')) for name in names)
        sample = (ROOT / 'config.example.js').read_bytes()
        assert all(archive.read(name) == sample for name in CONFIG_PATHS)
        assert sum(name.endswith('.vue') and name.startswith('src/views/') for name in names) == 11
        assert sum(name.endswith('.png') and name.startswith('docs/screenshots/') for name in names) == 19
    print(json.dumps({ 'file': str(OUTPUT), 'entries': len(names), 'bytes': OUTPUT.stat().st_size, 'sha256': hashlib.sha256(OUTPUT.read_bytes()).hexdigest(), 'config': 'sanitized examples', 'status': 'verified' }, ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()
