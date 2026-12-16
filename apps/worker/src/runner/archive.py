"""Extract bounded regular files; copy safe internal links without following them."""
import os
import posixpath
import pathlib
import stat
import sys
import tarfile
import zipfile
import unicodedata

archive, destination = sys.argv[1:3]
root = pathlib.Path(destination)
root.mkdir(parents=True, exist_ok=True)
seen, total = {}, 0
spellings = {}
regular_files = set()
limit = int(sys.argv[3]) if len(sys.argv) > 3 else 200 * 1024 * 1024
written = 0
entry_count = 0
entry_limit = int(sys.argv[4]) if len(sys.argv) > 4 else 20000

def target(name, size, is_dir, is_regular):
    global total, entry_count
    entry_count += 1
    if entry_count > entry_limit:
        raise ValueError("Archive exceeds entry limit")
    parts = name.removeprefix("./").rstrip("/").split("/")
    if (parts == ["."] or parts == [""]) and is_dir:
        return None
    if (name.startswith("/") or len(name.encode()) > 1024 or "\\" in name or ":" in name or "\x00" in name
            or len(parts) > 32 or any(p.casefold() in ("..", ".", ".git", "") or len(p.encode()) > 255 or any(ord(c) < 32 for c in p) for p in parts)):
        raise ValueError("Unsafe archive entry: " + name[:100])
    if not is_regular:
        raise ValueError("Archive contains a link or special file: " + repr(name[:100]))
    for i in range(1, len(parts) + 1):
        spelling = "/".join(parts[:i])
        canonical = unicodedata.normalize("NFC", spelling).casefold()
        if canonical in spellings and spellings[canonical] != spelling:
            raise ValueError("Archive has duplicate entries")
        spellings[canonical] = spelling
    key = unicodedata.normalize("NFC", "/".join(parts)).casefold()
    total += size
    if key in seen:
        raise ValueError("Archive has duplicate entries")
    if size < 0 or size > min(limit, 50 * 1024 * 1024) or len(seen) >= 20000 or total > limit:
        raise ValueError("Archive exceeds file/size limits")
    for ancestor in ("/".join(parts[:i]).casefold() for i in range(1, len(parts))):
        if ancestor in seen and not seen[ancestor]:
            raise ValueError("Archive has duplicate entries")
    if not is_dir and any(existing.startswith(key + "/") for existing in spellings):
        raise ValueError("Archive has duplicate entries")
    seen[key] = is_dir
    return root.joinpath(*parts)

def link_target(name, link):
    if (not link or link.startswith("/") or "\\" in link or ":" in link
            or any(ord(char) < 32 for char in link)):
        raise ValueError("Archive contains an unsafe link: " + repr(name[:100]) + " -> " + repr(link[:100]))
    resolved = posixpath.normpath(posixpath.join(posixpath.dirname(name), link))
    if resolved == ".." or resolved.startswith("../") or resolved not in regular_files:
        raise ValueError("Archive contains an unsafe link: " + repr(name[:100]) + " -> " + repr(link[:100]))
    return resolved

def materialize_links(links):
    global written
    for name, link, path in links:
        source = root.joinpath(*link_target(name, link).split("/"))
        size = source.stat().st_size
        if size > min(limit, 50 * 1024 * 1024) or written + size > limit:
            raise ValueError("Archive exceeds actual size limit")
        path.parent.mkdir(parents=True, exist_ok=True)
        with source.open("rb") as input_file, path.open("xb") as output_file:
            while chunk := input_file.read(65536):
                output_file.write(chunk)
        written += size
        path.chmod(0o777 if source.stat().st_mode & 0o111 else 0o666)

def write(path, reader, is_dir, executable=False):
    global written
    if path is None:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    if is_dir:
        path.mkdir(exist_ok=True)
    else:
        with open(path, "xb") as out:
            while chunk := reader.read(65536):
                written += len(chunk)
                if written > limit or out.tell() + len(chunk) > min(limit, 50 * 1024 * 1024):
                    raise ValueError("Archive exceeds actual size limit")
                out.write(chunk)
        path.chmod(0o777 if executable else 0o666)

with open(archive, "rb") as input_file:
    prefix = input_file.read(128)
if prefix.startswith(b"Rar!\x1a\x07\x00") and int.from_bytes(prefix[10:12], "little") & 1:
    raise ValueError("Multipart archive is not inspectable")
if prefix.startswith(b"Rar!\x1a\x07\x01\x00"):
    position = 12
    def vint():
        global position
        value = 0
        for shift in range(0, 70, 7):
            if position >= len(prefix):
                raise ValueError("Unreadable archive")
            byte = prefix[position]
            position += 1
            value |= (byte & 127) << shift
            if not byte & 128:
                return value
        raise ValueError("Unreadable archive")
    vint()
    header_type = vint()
    if header_type == 4:
        raise ValueError("Encrypted archive is not inspectable")
    if header_type != 1:
        raise ValueError("Unreadable archive")
    flags = vint()
    if flags & 1:
        vint()
    if flags & 2:
        vint()
    if vint() & 1:
        raise ValueError("Multipart archive is not inspectable")
if prefix.startswith(b"PK\x07\x08"):
    raise ValueError("Multipart archive is not inspectable")

if zipfile.is_zipfile(archive):
    with open(archive, "rb") as input_file:
        input_file.seek(max(0, os.path.getsize(archive) - 65557))
        tail = input_file.read()
    end = tail.rfind(b"PK\x05\x06")
    if end < 0 or any(tail[end + 4:end + 8]):
        raise ValueError("Multipart or unreadable archive is not inspectable")
    locator = tail[end - 20:end]
    if locator.startswith(b"PK\x06\x07") and (int.from_bytes(locator[4:8], "little") != 0 or int.from_bytes(locator[16:20], "little") != 1):
        raise ValueError("Multipart archive is not inspectable")
    with zipfile.ZipFile(archive) as z:
        if any(entry.flag_bits & 1 for entry in z.infolist()):
            raise ValueError("Encrypted archive is not inspectable")
        entries = []
        links = []
        for entry in z.infolist():
            kind = stat.S_IFMT(entry.external_attr >> 16)
            is_link = kind == stat.S_IFLNK
            valid = kind in (0, stat.S_IFREG, stat.S_IFDIR, stat.S_IFLNK)
            path = target(entry.filename, 0 if is_link else entry.file_size, entry.is_dir(), valid and not entry.flag_bits & 1)
            entries.append((entry, path, is_link))
            if not entry.is_dir() and not is_link:
                regular_files.add(entry.filename.removeprefix("./"))
        for entry, path, is_link in entries:
            if is_link:
                if entry.file_size > 1024:
                    raise ValueError("Archive contains an unsafe link: " + repr(entry.filename[:100]))
                with z.open(entry) as stream:
                    raw_link = stream.read(1025)
                if len(raw_link) > 1024:
                    raise ValueError("Archive contains an unsafe link: " + repr(entry.filename[:100]))
                try:
                    link = raw_link.decode("utf-8", errors="strict")
                except UnicodeDecodeError:
                    raise ValueError("Archive contains an unsafe link: " + repr(entry.filename[:100])) from None
                links.append((entry.filename.removeprefix("./"), link, path))
        for name, link, _ in links:
            link_target(name, link)
        for entry, path, is_link in entries:
            if is_link:
                continue
            with z.open(entry) as stream:
                write(path, stream, entry.is_dir(), bool(entry.external_attr >> 16 & 0o111))
        materialize_links(links)
elif tarfile.is_tarfile(archive):
    with tarfile.open(archive, "r:*") as tar:
        entries = []
        links = []
        for entry in tar:
            path = target(entry.name, 0 if entry.issym() else entry.size, entry.isdir(), entry.isfile() or entry.isdir() or entry.issym())
            entries.append((entry, path))
            if entry.isfile():
                regular_files.add(entry.name.removeprefix("./"))
            if entry.issym():
                links.append((entry.name.removeprefix("./"), entry.linkname, path))
        for name, link, _ in links:
            link_target(name, link)
        for entry, path in entries:
            if entry.issym():
                continue
            write(path, tar.extractfile(entry) if entry.isfile() else None, entry.isdir(), bool(entry.mode & 0o111))
        materialize_links(links)

else:
    if not prefix.startswith((b"Rar!\x1a\x07\x00", b"Rar!\x1a\x07\x01\x00", b"7z\xbc\xaf\x27\x1c")):
        raise ValueError("Unreadable archive")
    import ctypes as C
    import ctypes.util
    lib = C.CDLL(ctypes.util.find_library("archive"))
    for name, result, args in [
        ("archive_read_new", C.c_void_p, []),
        ("archive_read_support_filter_all", C.c_int, [C.c_void_p]),
        ("archive_read_support_format_all", C.c_int, [C.c_void_p]),
        ("archive_read_open_filename", C.c_int, [C.c_void_p, C.c_char_p, C.c_size_t]),
        ("archive_read_next_header", C.c_int, [C.c_void_p, C.POINTER(C.c_void_p)]),
        ("archive_entry_pathname_utf8", C.c_char_p, [C.c_void_p]),
        ("archive_entry_size", C.c_longlong, [C.c_void_p]),
        ("archive_entry_filetype", C.c_uint, [C.c_void_p]),
        ("archive_entry_symlink", C.c_char_p, [C.c_void_p]),
        ("archive_entry_hardlink", C.c_char_p, [C.c_void_p]),
        ("archive_entry_is_encrypted", C.c_int, [C.c_void_p]),
        ("archive_read_data", C.c_longlong, [C.c_void_p, C.c_void_p, C.c_size_t]),
        ("archive_read_free", C.c_int, [C.c_void_p]),
    ]:
        fn = getattr(lib, name)
        fn.restype, fn.argtypes = result, args
    paths = []
    for validate in (True, False):
        handle = lib.archive_read_new()
        try:
            lib.archive_read_support_filter_all(handle)
            lib.archive_read_support_format_all(handle)
            if lib.archive_read_open_filename(handle, os.fsencode(archive), 65536) != 0:
                raise ValueError("Unreadable archive")
            entry = C.c_void_p()
            index = 0
            while True:
                result = lib.archive_read_next_header(handle, C.byref(entry))
                if result == 1:
                    break
                if result != 0:
                    raise ValueError("Unreadable archive")
                kind = lib.archive_entry_filetype(entry)
                if lib.archive_entry_is_encrypted(entry):
                    raise ValueError("Encrypted archive is not inspectable")
                if validate:
                    name = lib.archive_entry_pathname_utf8(entry).decode('utf-8', errors='strict')
                    paths.append(target(name, lib.archive_entry_size(entry), kind == stat.S_IFDIR,
                        kind in (stat.S_IFDIR, stat.S_IFREG) and not lib.archive_entry_symlink(entry) and not lib.archive_entry_hardlink(entry)))
                else:
                    class Reader:
                        def read(self, size):
                            buffer = C.create_string_buffer(size)
                            count = lib.archive_read_data(handle, buffer, size)
                            if count < 0:
                                raise ValueError("Unreadable archive")
                            return buffer.raw[:count]
                    write(paths[index], Reader(), kind == stat.S_IFDIR)
                index += 1
        finally:
            lib.archive_read_free(handle)

for directory, _, _ in os.walk(root):
    if pathlib.Path(directory) != root:
        pathlib.Path(directory).chmod(0o777)
