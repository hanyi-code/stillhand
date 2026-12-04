import hashlib, json, sys, zipfile
from pathlib import Path

root = Path(__file__).resolve().parent.parent
version = json.loads((root / '.codex-plugin' / 'plugin.json').read_text(encoding='utf-8'))['version']
destination = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / '.artifacts' / ('stillhand-mcp-' + version + '-source.zip')
destination.parent.mkdir(parents=True, exist_ok=True)
required = ['.codex-plugin/plugin.json', '.mcp.json', 'server.mjs', 'skills/stillhand/SKILL.md', 'native/windows/Desktop.cs', 'native/macos/Desktop.m', 'native/linux/desktop.py', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'README.md', 'README.zh-CN.md', 'docs/API.md']
for name in required:
    if not (root / name).is_file():
        raise RuntimeError('Missing package member: ' + name)
with zipfile.ZipFile(str(destination), 'w', compression=zipfile.ZIP_DEFLATED) as bundle:
    for item in sorted(root.rglob('*')):
        relative = item.relative_to(root)
        allowed_dirs = {'browser', '.codex-plugin', '.github', 'docs', 'examples', 'lib', 'native', 'skills', 'test', 'tools'}
        allowed_files = {'server.mjs', 'package.json', '.mcp.json', 'README.md', 'README.zh-CN.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', '.gitattributes', 'SECURITY.md', 'CHANGELOG.md', '.gitignore', '.npmignore'}
        if relative.parts[0] not in allowed_dirs and relative.as_posix() not in allowed_files:
            continue
        if any(part in ['.artifacts', 'node_modules', '__pycache__', '.git'] for part in relative.parts):
            continue
        if item.is_symlink():
            raise RuntimeError('Refusing to package a symlink: ' + str(item))
        if not item.is_file() or item.name.startswith('.env') or item.suffix.lower() in ['.log', '.zip', '.tgz', '.pyc', '.exe', '.dll', '.png', '.jpg', '.jsonl', '.sqlite', '.db']:
            continue
        bundle.write(str(item), relative.as_posix())
with zipfile.ZipFile(str(destination)) as bundle:
    assert bundle.testzip() is None
    assert all(member in bundle.namelist() for member in required)
    manifest = json.loads(bundle.read('.codex-plugin/plugin.json').decode('utf-8'))
    assert manifest['name'] == 'stillhand'
print(json.dumps({'archive': str(destination), 'bytes': destination.stat().st_size, 'sha256': hashlib.sha256(destination.read_bytes()).hexdigest()}, ensure_ascii=False))
