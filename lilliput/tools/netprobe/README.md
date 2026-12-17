# netprobe: a TCP check for the guest

A small static C program that opens a TCP socket in the guest and connects to
`IP PORT`. It prints `[PASS]` or `[FAIL]` at each step: socket, connect, close.
It's the first check that guest networking works inside the tab.

```sh
cc -static -O2 -o netprobe netprobe.c      # any x86-64 Linux toolchain
cp netprobe <site>/pack/rootfs/netprobe    # reproduce/browser.sh does this for you
```

Run it in the tab with the in-browser network stack turned on:

```
index.html?net=browser&cmd=/netprobe%20<IP>%20<PORT>
```

The guest gets `192.168.127.10/24` with gateway and DNS `192.168.127.1`
(the in-browser stack, see `../../reproduce/web/net/README.md`).
