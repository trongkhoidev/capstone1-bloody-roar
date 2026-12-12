import concurrent.futures
import datetime
import hashlib
import json
import os
import pathlib
import re
import subprocess
import time

started = time.monotonic()
root = pathlib.Path('/src')
findings, issues, engines = [], [], {'rules': 'br-source-1'}
excluded = set()
files = sorted(p for p in root.rglob('*') if p.is_file())
hash_value = hashlib.sha256()

def finding(kind, file, rule, message, action, line=None, confidence='HIGH'):
    item = dict(kind=kind, severity='CRITICAL' if kind == 'malware' else 'HIGH' if kind in ('secret', 'suspicious_script') else 'MEDIUM', confidence=confidence, path=str(file), rule=rule, engine='clamav' if kind == 'malware' else 'gitleaks' if rule.startswith('gitleaks:') else 'br-static', message=message, action=action, evidence='[redacted; see rule and location]')
    if line:
        item['line'] = line
    findings.append(item)
    if kind in ('secret', 'sensitive_file'):
        excluded.add(str(file))

credential_name = r'''\b[\w.-]*?(?:password|passwd|token|secret|api[_-]?key|private[_-]?key)(?:[_-]?(?:value|key)|\d+)?["']?\s*[:=]\s*'''
assignment = re.compile(credential_name + r'''["']([^"'\s]{8,})["']''', re.I)
config_assignment = re.compile(r'^\s*(?:export\s+)?' + credential_name + r'''([^\s"'#;,]{8,})''', re.I)
placeholder = re.compile(r'(?i)^(?:(?:example|sample|placeholder|changeme|change_me|dummy|test)(?:[-_](?:password|passwd|token|secret|api[-_]?key|value))?|your[-_](?:password|passwd|token|secret|api[-_]?key)(?:[-_]here)?|[x*]+|<[^>]+>|\$?\{\{[\w .|]+}}|\$\{[^}]+\}|\$[A-Z_][A-Z0-9_]*)$')
credential_url = re.compile(r'''(?i)\b(?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?)://[^\s:@/"']+:([^\s@/"']+)@''')
registry_auth = re.compile(r'''(?im)(?:^|[:\s])(?:_authToken|_auth|_password|password|token)\s*=\s*["']?([^\s"'#;]+)''')
for file in files:
    rel = str(file.relative_to(root))
    data = file.read_bytes()
    hash_value.update(rel.encode() + b'\0' + hashlib.sha256(data).digest())
    name = file.name.lower()
    public_pem = re.fullmatch(rb'\s*-----BEGIN (PUBLIC KEY|RSA PUBLIC KEY|CERTIFICATE)-----\s+[A-Za-z0-9+/=\s]+-----END \1-----\s*', data)
    if ((name == '.env' or name.startswith('.env.') and name != '.env.example')
            or re.search(r'\.(pem|key)$', name) and not public_pem
            or re.search(r'\.(p12|pfx|jks|keystore)$', name)
            or name.startswith('id_rsa') and not name.endswith('.pub')
            or re.match(r'^(secrets?|credentials)\.', name) or name == '.netrc'):
        finding('sensitive_file', rel, 'sensitive-file', 'Sensitive configuration or key file.', 'Remove it or confirm sharing; rotate real credentials.')
    if name == '.gitmodules' or data.startswith(b'version https://git-lfs.github.com/spec/v1'):
        issues.append('External submodule or LFS content is not fetched; upload the files directly.')
    if re.search(r'\.(zip|rar|7z|tar|gz|tgz|bz2|xz|jar|war)$', name) or data[:4] in (b'PK\x03\x04', b'Rar!', b'7z\xbc\xaf') or data[:2] == b'\x1f\x8b' or data[257:262] == b'ustar' or data.startswith((b'BZh', b'\xfd7zXZ\x00')):
        issues.append('Nested archive is not inspected; remove it and upload inspectable files.')
    if b'\0' in data:
        continue
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        issues.append('Unreadable text content.')
        continue
    if name in ('.npmrc', '.pypirc', 'pip.conf', 'pip.ini') and any(not placeholder.fullmatch(m.group(1)) for pattern in (registry_auth, credential_url) for m in pattern.finditer(text)):
        finding('sensitive_file', rel, 'registry-credentials', 'Package registry configuration contains possible credentials.', 'Remove the credentials or confirm sharing; rotate real credentials.')
    patterns = (assignment, credential_url)
    if name == '.env' or name.startswith('.env.') or file.suffix.lower() in ('.yaml', '.yml', '.ini', '.conf', '.properties', '.toml'):
        patterns += (config_assignment,)
    for number, line in enumerate(text.splitlines(), 1):
        if re.search(r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----', line) or any(not placeholder.fullmatch(m.group(1)) for pattern in patterns for m in pattern.finditer(line)):
            finding('secret', rel, 'credential-literal', 'Possible hardcoded credential.', 'Remove the credential or confirm sharing. Revoke/rotate real keys.', number)
        executable = file.suffix.lower() not in ('.md', '.mdx', '.rst', '.adoc') and not line.lstrip().startswith(('#', '//'))
        if executable and (re.search(r'\b(?:curl|wget)\b[^\n|;]*\|\s*(?:sudo\s+)?(?:env\s+)?(?:ba|z|k)?sh\b', line)
                or re.search(r'\b(?:ba|z|k)?sh\s+<\(\s*(?:curl|wget)\b', line)
                or re.search(r'\b(?:eval|exec)\s*\([^\n]*(?:base64|b64decode|fromCharCode)', line)
                or re.search(r'\b(?:curl|wget)\b[^\n]*(?:(?:--data(?:-binary|-raw|-urlencode)?|-[dF])(?:\s+|=)[^\n;]*@|(?:--upload-file|--post-file|-T)(?:\s+|=))[^\n;]*(?:\.env\b|id_rsa\b|credentials\b)', line)):
            finding('suspicious_script', rel, 'remote-execution-or-exfiltration', 'Downloads and executes code, decodes code for execution, or uploads credential files.', 'Replace this behavior. Acknowledgement permits download only; execution remains disabled.', number, 'MEDIUM')
        if len(findings) > 2000:
            issues.append('Finding limit exceeded.')
            break


def run(args, output):
    try:
        with open(output, 'wb') as log:
            result = subprocess.run(args, stdout=log, stderr=subprocess.DEVNULL, timeout=45, check=False)
        if pathlib.Path(output).stat().st_size > 2_000_000:
            return None
        return result.returncode
    except (OSError, subprocess.TimeoutExpired):
        return None


def leaks():
    version = leak_version
    code = run(['gitleaks', 'dir', '/src', '--config=/guard/gitleaks.toml', '--gitleaks-ignore-path=/guard/no-ignore', '--ignore-gitleaks-allow', '--redact=100', '--no-banner', '--exit-code=10', '--max-target-megabytes=201', '--max-archive-depth=0', '--report-format=json', '--report-path=/tmp/leaks.json'], '/tmp/leaks.log')
    report = pathlib.Path('/tmp/leaks.json')
    if code not in (0, 10) or not report.is_file() or report.stat().st_size > 2_000_000:
        raise ValueError()
    rows = json.loads(report.read_text())
    if not isinstance(rows, list) or (code == 10) != bool(rows):
        raise ValueError()
    return version, rows


def malware_metadata():
    version = subprocess.run(['clamscan', '--database=/var/lib/clamav', '--version'], capture_output=True, timeout=5, check=True).stdout.decode().strip()
    signatures = sorted(pathlib.Path('/var/lib/clamav').glob('*'))
    digest = hashlib.sha256()
    if not signatures:
        raise ValueError()
    for signature in signatures:
        if signature.is_file():
            with signature.open('rb') as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                    digest.update(chunk)
    date = version.split('/', 2)[2]
    if (datetime.datetime.now(datetime.timezone.utc) - datetime.datetime.strptime(date, '%a %b %d %H:%M:%S %Y').replace(tzinfo=datetime.timezone.utc)).days > 7:
        raise ValueError()
    return version + '/' + digest.hexdigest()

def malware():
    version = clam_version
    code = run(['clamscan', '--database=/var/lib/clamav', '--recursive', '--infected', '--stdout', '--max-filesize=201M', '--max-scansize=201M', '--max-files=20001', '--max-recursion=8', '--max-dir-recursion=40', '--alert-exceeds-max=yes', '--alert-encrypted=yes', '--alert-broken=yes', '/src'], '/tmp/clam.log')
    with open('/tmp/clam.log') as output:
        log = output.read(2_000_000)
    complete = code in (0, 1) and 'ERROR' not in log and 'WARNING' not in log and 'Scanned files:' in log
    return version, code, log, complete

content_hash = hash_value.hexdigest()
leak_version, clam_version = '', ''
try:
    leak_version = subprocess.run(['gitleaks', 'version'], capture_output=True, timeout=5, check=True).stdout.decode().strip()
    clam_version = malware_metadata()
except (OSError, ValueError, IndexError, subprocess.SubprocessError):
    issues.append('Scanner metadata or signatures unavailable or outdated.')
cache_key = hashlib.sha256((content_hash + leak_version + clam_version + pathlib.Path(__file__).read_text() + pathlib.Path('/guard/gitleaks.toml').read_text()).encode()).hexdigest()
cache = pathlib.Path('/cache') / (cache_key + '.json')
if leak_version and clam_version and cache.is_file() and cache.stat().st_size < 2_000_000:
    try:
        cached = json.loads(cache.read_text())
        if cached['complete'] and cached['contentHash'] == content_hash:
            cached['scanMs'] = round((time.monotonic() - started) * 1000)
            print(json.dumps(cached))
            raise SystemExit(0)
    except (ValueError, KeyError, TypeError, OSError):
        pass

with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    jobs = {'gitleaks': pool.submit(leaks), 'clamav': pool.submit(malware)}
    for engine, job in jobs.items():
        try:
            result = job.result()
            engines[engine] = result[0]
            if engine == 'gitleaks':
                for row in result[1]:
                    rel = row['File'].removeprefix('/src/')
                    if rel not in {str(p.relative_to(root)) for p in files} or not isinstance(row['StartLine'], int):
                        raise ValueError()
                    finding('secret', rel, 'gitleaks:' + re.sub(r'[^a-zA-Z0-9_-]', '', row['RuleID'])[:100], 'Possible secret detected by Gitleaks.', 'Remove it or confirm sharing. Revoke/rotate real credentials.', row['StartLine'])
            else:
                matches = re.findall(r'^/src/(.*): ([\w.\-]+) FOUND$', result[2], re.M)
                if not result[3] or result[1] == 0 and matches:
                    issues.append('clamav unavailable, timed out or returned an invalid report.')
                if result[1] == 1 and not matches:
                    raise ValueError()
                for rel, signature in matches:
                    if signature.startswith(('Heuristics.', 'PUA.')):
                        issues.append('Antivirus heuristic, encrypted content or scan limit; provide inspectable source.')
                    else:
                        finding('malware', rel, signature, 'Antivirus signature detected: ' + signature, 'Replace the source. No owner override is available.')
        except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
            issues.append(engine + ' unavailable, timed out or returned an invalid report.')

if len(findings) > 2000:
    issues.append('Finding limit exceeded; source cannot be released.')
findings = sorted(findings, key=lambda f: (f['kind'] != 'malware', f['path'], f.get('line', 0), f['rule']))[:2000]
content_hash = hash_value.hexdigest()
version = hashlib.sha256(json.dumps(dict(contentHash=content_hash, engines=engines, findings=findings, rules=pathlib.Path('/guard/gitleaks.toml').read_text() + pathlib.Path(__file__).read_text()), sort_keys=True).encode()).hexdigest()
report = dict(version=version, contentHash=content_hash, complete=not issues, findings=findings, engines=engines, scanMs=round((time.monotonic()-started)*1000), issues=sorted(set(issues)))
if report['complete'] and cache.parent.is_dir():
    cache.write_text(json.dumps(report))
    for old in sorted(cache.parent.glob('*.json'), key=lambda p: p.stat().st_mtime, reverse=True)[100:]:
        old.unlink(missing_ok=True)
print(json.dumps(report))
