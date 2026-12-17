#!/usr/bin/env python3
"""Post-build fix for QEMU-wasm's Emscripten JS glue (out.js).

Emscripten's generated ___syscall_symlinkat passes the raw wasm pointers for
`target` and `linkpath` on to SYSCALLS.calculateAt() and FS.symlink(), where
every sibling syscall (mkdirat, readlinkat, ...) first converts them with
SYSCALLS.getStr(). Any guest symlink() therefore crashed the emulator with
"TypeError: path.charAt is not a function" (Codex creates symlinks in
~/.codex/tmp/arg0 at startup).

Usage: fix-out-js.py path/to/out.js     (idempotent; fails if the code changed)
"""
import sys

BROKEN = """ target >>>= 0;
 linkpath >>>= 0;
 try {
  linkpath = SYSCALLS.calculateAt(newdirfd, linkpath);
  FS.symlink(target, linkpath);"""
FIXED = """ target >>>= 0;
 linkpath >>>= 0;
 try {
  target = SYSCALLS.getStr(target);
  linkpath = SYSCALLS.getStr(linkpath);
  linkpath = SYSCALLS.calculateAt(newdirfd, linkpath);
  FS.symlink(target, linkpath);"""

path = sys.argv[1]
src = open(path, encoding="utf-8").read()
if FIXED in src:
    print(f"    {path}: symlinkat already fixed")
elif src.count(BROKEN) == 1:
    open(path, "w", encoding="utf-8").write(src.replace(BROKEN, FIXED))
    print(f"    {path}: fixed ___syscall_symlinkat (getStr on target and linkpath)")
else:
    sys.exit(f"{path}: ___syscall_symlinkat not in the expected form; check the Emscripten version")
