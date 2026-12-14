import pathlib
import re
import subprocess
import sys
repo, commit = sys.argv[1:3]
if not re.fullmatch(r'https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', repo) or not re.fullmatch(r'[a-f0-9]{40}', commit):
    raise ValueError('Invalid pinned repository')
root = pathlib.Path('/repo/work')
subprocess.run(['git', 'init', '-q', str(root)], check=True, timeout=10, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
subprocess.run(['git', '-c', 'core.hooksPath=/dev/null', '-c', 'protocol.file.allow=never', '-c', 'protocol.ext.allow=never', '-c', 'submodule.recurse=false', '-C', str(root), 'fetch', '--quiet', '--no-tags', '--depth=1', '--', repo, commit], check=True, timeout=90, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
resolved = subprocess.run(['git', '-C', str(root), 'rev-parse', 'FETCH_HEAD^{commit}'], check=True, timeout=10, capture_output=True).stdout.decode().strip()
if resolved != commit:
    raise ValueError('Pinned revision mismatch')
subprocess.run(['git', '-C', str(root), 'archive', '--format=tar.gz', '--output=/out/source.tar.gz', commit], check=True, timeout=30, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
