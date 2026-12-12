import datetime
import hashlib
import json
import pathlib
import signal
import socket
import subprocess
import time


def metadata():
    version = subprocess.run(['clamscan', '--database=/var/lib/clamav', '--version'], capture_output=True, timeout=5, check=True).stdout.decode().strip()
    signatures = sorted(pathlib.Path('/var/lib/clamav').glob('*'))
    digest = hashlib.sha256()
    if not signatures:
        raise ValueError()
    for signature in signatures:
        if signature.is_file():
            digest.update(signature.name.encode() + b'\0')
            digest.update(signature.stat().st_size.to_bytes(8, 'big'))
            with signature.open('rb') as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                    digest.update(chunk)
    date = version.split('/', 2)[2]
    if (datetime.datetime.now(datetime.timezone.utc) - datetime.datetime.strptime(date, '%a %b %d %H:%M:%S %Y').replace(tzinfo=datetime.timezone.utc)).days > 7:
        raise ValueError()
    return version + '/' + digest.hexdigest()


def daemon_version():
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(5)
        client.connect('/run/clamav/clamd.sock')
        client.sendall(b'zVERSION\0')
        response = bytearray()
        while not response.endswith(b'\0'):
            chunk = client.recv(1024)
            if not chunk or len(response) + len(chunk) > 1024:
                raise ValueError()
            response.extend(chunk)
        return response[:-1].decode().strip()


def identity():
    return hashlib.sha256(pathlib.Path('/guard/clamd.conf').read_bytes() + pathlib.Path(__file__).read_bytes()).hexdigest()


def validate_daemon(expected):
    ready = json.loads(pathlib.Path('/run/clamav/ready.json').read_text())
    if ready != dict(signatures=expected, policy=identity()) or daemon_version() != expected.rsplit('/', 1)[0]:
        raise ValueError()


if __name__ == '__main__':
    ready = pathlib.Path('/run/clamav/ready.json')
    ready.unlink(missing_ok=True)
    expected = metadata()
    policy = identity()
    process = subprocess.Popen(['clamd', '--config-file=/guard/clamd.conf'])
    signal.signal(signal.SIGTERM, lambda *_: process.terminate())
    signal.signal(signal.SIGINT, lambda *_: process.terminate())
    try:
        deadline = time.monotonic() + 60
        while process.poll() is None:
            try:
                if daemon_version() == expected.rsplit('/', 1)[0]:
                    if metadata() != expected:
                        raise RuntimeError('Signature directory changed during daemon startup')
                    staging = ready.with_suffix('.tmp')
                    staging.write_text(json.dumps(dict(signatures=expected, policy=policy)))
                    staging.chmod(0o600)
                    staging.replace(ready)
                    break
            except (OSError, ValueError):
                pass
            if time.monotonic() >= deadline:
                raise RuntimeError('Antivirus daemon startup timed out')
            time.sleep(0.2)
        raise SystemExit(process.wait())
    finally:
        ready.unlink(missing_ok=True)
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=10)
