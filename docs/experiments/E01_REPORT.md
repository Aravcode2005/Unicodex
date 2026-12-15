# E01 — Independent Memory Subsystem Validation

Date: 2026-12-11
Project: Unicodex
Status: PASSED

## Environment

- Host: Arch Linux
- Architecture: x86_64
- Runtime: Unikraft Prometheus 0.14.0~f4518e7d
- Virtualization: QEMU/KVM
- Loader: app-elfloader
- Libc: musl
- Build: full-debug

## Background

A minimal dynamically linked Linux pthread program
crashes inside Unikraft with RIP=0x0 during the
pthread_create execution path.

The root cause remains unconfirmed.

## Objective

Determine whether basic memory operations work
independently of additional thread creation.

## Hypothesis

A general memory allocation failure may contribute
to the pthread crash.

## Methodology

1. Implement a standalone single-threaded C program.
2. Test automatic stack variable access.
3. Test malloc and free.
4. Test anonymous mmap.
5. Write to and read from allocated memory.
6. Invoke munmap.
7. Execute the binary natively on Linux.
8. Execute the same binary inside Unikraft.
9. Inspect application and kernel debug logs.

## Results

Native Linux: PASS
Unikraft: PASS

Stack value: 42
Heap value: A
Mapped memory value: B

## Observations

- ELF executable loaded successfully.
- Dynamic musl interpreter loaded successfully.
- ELF segment permissions were applied.
- Application reached main().
- malloc triggered a 16384-byte anonymous mapping.
- Mapping base: 0x1000002000
- Heap pointer: 0x1000002020
- Subsequent 4096-byte mmap reused 0x1000002000.
- Memory writes and reads succeeded.
- munmap reached the syscall implementation.
- Initial application thread terminated.
- Scheduler garbage-collected the terminated thread.
- No critical execution fault appeared in the
  supplied E01 debug output.

## Relevant Components

- appelfloader/elf_load.c
- appelfloader/elf_ctx.c
- appelfloader/brk.c
- libsyscall_shim
- libposix_mmap
- libuksched
- libposix_process

## Conclusion

Basic single-threaded memory allocation and access
work in the tested Unikraft configuration.

The evidence weakens the hypothesis that a general
memory allocation failure causes the pthread crash.

Further investigation should focus on thread-specific
memory allocation, clone semantics, TLS initialization,
execution context and scheduler behavior.

## Limitations

- Only basic memory operations were tested.
- munmap return values were not explicitly checked.
- Child thread stacks were not tested.
- TLS correctness was not established.
- Root cause of the original crash remains unknown.
- Results apply to the tested build and configuration.

## Evidence

Source: investigation/tests/e01_memory.c
Binary: investigation/tests/e01_memory
Guest trace: investigation/e01_memory.log

## Next Experiment

E02 — Compare statically and dynamically linked
pthread executables under identical guest conditions.
