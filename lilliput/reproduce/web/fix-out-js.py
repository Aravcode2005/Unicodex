#!/usr/bin/env python3
"""Post-build fixes for QEMU-wasm's Emscripten JS glue (out.js).

1. symlinkat

Emscripten's generated ___syscall_symlinkat passes the raw wasm pointers for
`target` and `linkpath` on to SYSCALLS.calculateAt() and FS.symlink(), where
every sibling syscall (mkdirat, readlinkat, ...) first converts them with
SYSCALLS.getStr(). Any guest symlink() therefore crashed the emulator with
"TypeError: path.charAt is not a function" (Codex creates symlinks in
~/.codex/tmp/arg0 at startup).

2. Keyboard input
xterm-pty's fd_read waits for input even when QEMU set stdin O_NONBLOCK, and
readv() here calls read() until its buffer is full. The first key therefore
froze QEMU's main loop and never reached the guest. Reads no longer wait.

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


READ_START = "var _fd_read = (fd, iov, iovcnt, pnum) => PTY_handleSleep(wakeUp => {\n"
READ_FIXED = '''// Non-blocking terminal reads. QEMU sets stdin O_NONBLOCK, but xterm-pty's
// fd_read waits when no input is left, and this libc's readv() calls read()
// until the buffer is full. Together the first key froze QEMU's main loop.
// Now an empty terminal ends a read that already got data (0), or is EAGAIN (6).
var PTY_readGotData = false;

var _fd_read = (fd, iov, iovcnt, pnum) => {
 let result = xterm_pty_old_fd_read(fd, iov, iovcnt, pnum);
 if (result === 1006) {
  HEAPU32[((pnum) >>> 2) >>> 0] = 0;
  result = PTY_readGotData ? 0 : 6;
  PTY_readGotData = false;
 } else if (fd === 0 && result === 0) {
  PTY_readGotData = HEAPU32[((pnum) >>> 2) >>> 0] < HEAPU32[(((iov) + (4)) >>> 2) >>> 0];
 }
 return result;
};
'''

src = open(path, encoding="utf-8").read()
if READ_FIXED in src:
    print(f"    {path}: terminal reads already fixed")
elif src.count(READ_START) == 1 and "xterm_pty_old_fd_read" in src:
    start = src.index(READ_START)
    end = src.index("\n});\n", start) + len("\n});\n")
    open(path, "w", encoding="utf-8").write(src[:start] + READ_FIXED + src[end:])
    print(f"    {path}: terminal reads no longer wait")
else:
    sys.exit(f"{path}: _fd_read not in the expected form; check the xterm-pty version")
