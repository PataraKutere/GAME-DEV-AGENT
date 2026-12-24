#!/usr/bin/env python3
"""Check Android ARM64 ELF segment alignment (16 KiB), not only ZIP alignment."""
import pathlib
import struct
import sys
import zipfile

PAGE = 16384

def check_elf(data, name):
    if len(data) < 64 or data[:6] != b'\x7fELF\x02\x01':
        raise ValueError(f'{name}: expected little-endian ELF64')
    if struct.unpack_from('<H', data, 18)[0] != 183:
        raise ValueError(f'{name}: expected AArch64 machine')
    phoff = struct.unpack_from('<Q', data, 32)[0]
    phentsize, phnum = struct.unpack_from('<HH', data, 54)
    if phentsize < 56 or phoff + phentsize * phnum > len(data):
        raise ValueError(f'{name}: invalid program headers')
    count = 0
    for i in range(phnum):
        typ, flags, offset, vaddr, _, filesz, memsz, align = struct.unpack_from('<IIQQQQQQ', data, phoff + i * phentsize)
        if typ != 1:
            continue
        count += 1
        if align < PAGE or align & (align - 1) or offset % PAGE != vaddr % PAGE:
            raise ValueError(f'{name}: incompatible LOAD segment alignment {align:#x}')
        if offset + filesz > len(data) or memsz < filesz:
            raise ValueError(f'{name}: invalid LOAD segment size')
    if not count:
        raise ValueError(f'{name}: no LOAD segments')
    return count

def check_apk(path):
    with zipfile.ZipFile(path) as archive:
        if len(archive.namelist()) != len(set(archive.namelist())):
            raise ValueError('APK has duplicate ZIP names')
        libs = [name for name in archive.namelist() if name.startswith('lib/') and name.endswith('.so')]
        if not libs or any(not name.startswith('lib/arm64-v8a/') for name in libs):
            raise ValueError('APK must contain ARM64 native libraries only')
        for name in libs:
            count = check_elf(archive.read(name), name)
            print(f'{name}: {count} LOAD segments support 16 KiB pages')
    return len(libs)

if __name__ == '__main__':
    try:
        print(f'{check_apk(pathlib.Path(sys.argv[1]))} ARM64 libraries passed ELF alignment')
    except (ValueError, OSError, zipfile.BadZipFile, struct.error) as exc:
        raise SystemExit(f'APK native compatibility check failed: {exc}')
