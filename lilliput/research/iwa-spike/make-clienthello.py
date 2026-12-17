# Produce a real TLS 1.3 ClientHello for a hostname, using Python's ssl with
# in-memory BIOs (no network). The IWA sends these bytes over a raw TCPSocket;
# a real server must answer with a ServerHello (record type 0x16).
import ssl, sys, json
host = sys.argv[1]
ctx = ssl.create_default_context()
inc, out = ssl.MemoryBIO(), ssl.MemoryBIO()
obj = ctx.wrap_bio(inc, out, server_hostname=host)
try:
    obj.do_handshake()
except ssl.SSLWantReadError:
    pass
print(json.dumps({"host": host, "hex": out.read().hex()}))
