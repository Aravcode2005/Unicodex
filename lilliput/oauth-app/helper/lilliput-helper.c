// lilliput-helper: runs one unmodified agent inside the unikernel and gives it
// a way to receive its OAuth redirect.
//
//   lilliput-helper [--proxy URL] [--size COLSxROWS] [--scan-from N] [--scan-count N] -- /claude auth login
//
// 1. Starts the agent with HTTPS_PROXY/HTTP_PROXY set to the in-browser proxy
//    (default http://192.168.127.253:80). The proxy only copies bytes for
//    CONNECT tunnels: the agent's own TLS talks to the real server.
//    NO_PROXY keeps the agent's loopback traffic local.
// 2. Listens on 0.0.0.0:7000. The browser page forwards the redirect it
//    receives on the host's 127.0.0.1:<port> to here. The first line says
//    where it goes:
//      "<port>\n" -> connect to 127.0.0.1:<port> (the agent's callback
//                    listener) and copy bytes both ways
//      "SCAN\n"   -> reply with the loopback ports that accept connections
//                    in [scan-from, scan-from + scan-count), then close
//      "OPEN <url>\n" -> pass a link to the page (see 3)
// 3. Is the guest's $BROWSER, under the name /lilliput-open. The agent starts
//    it with its sign-in link, the one that redirects to the agent's own
//    loopback port. It goes to the page as a private terminal sequence
//    (OSC 7777), and the page offers to open it. (The link the agent prints is
//    a different one, for pasting a code by hand.)
// 4. Exits with the agent's exit status.
//
// Nothing here reads or stores what passes through: it is a byte pipe.

#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>
#include <time.h>

extern char **environ;

#define MAXC 64
#define LISTEN_PORT 7000

struct pair { int a, b; int hdr; char line[4096]; int linelen; };
static struct pair P[MAXC];
static int scan_from = 49152, scan_count = 1024, debug = 0;

static int set_nb(int fd) { int f = fcntl(fd, F_GETFL); return fcntl(fd, F_SETFL, f | O_NONBLOCK); }

static int connect_lo(int port) {
	int s = socket(AF_INET, SOCK_STREAM, 0);
	if (s < 0) return -1;
	struct sockaddr_in a = { .sin_family = AF_INET, .sin_port = htons(port) };
	a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
	struct timespec t0, t1; clock_gettime(CLOCK_MONOTONIC, &t0);
	// Unikraft returns a positive errno (e.g. 104) from connect() for a
	// refused loopback port instead of -1: treat any non-zero as failure.
	int r = connect(s, (void *)&a, sizeof a);
	clock_gettime(CLOCK_MONOTONIC, &t1);
	int e = errno, soerr = 0; socklen_t sl = sizeof soerr;
	getsockopt(s, SOL_SOCKET, SO_ERROR, &soerr, &sl);
	if (debug) fprintf(stderr, "[lilliput-helper] connect 127.0.0.1:%d -> %d errno %d so_error %d (%ld ms)\n", port, r, r ? e : 0, soerr, (t1.tv_sec - t0.tv_sec) * 1000 + (t1.tv_nsec - t0.tv_nsec) / 1000000);
	if (r != 0 || soerr) { close(s); return -1; }
	return s;
}

static void do_scan(int fd) {
	char out[4096]; int len = 0;
	{ int s7 = connect_lo(LISTEN_PORT); len += snprintf(out, sizeof out, "self7000=%s ports: ", s7 >= 0 ? "ok" : "fail"); if (s7 >= 0) close(s7); }
	for (int p = scan_from; p < scan_from + scan_count && p < 65536; p++) {
		int s = connect_lo(p);
		if (s >= 0) { close(s); len += snprintf(out + len, sizeof out - len, "%d ", p); }
		if (len > (int)sizeof out - 16) break;
	}
	out[len++] = '\n';
	ssize_t w = write(fd, out, len);
	int fl = fcntl(fd, F_GETFL);
	if (debug) fprintf(stderr, "[lilliput-helper] scan reply %d bytes -> write %zd errno %d flags 0x%x\n", len, w, w < 0 ? errno : 0, fl);
}

static void drop(int i) {
	if (P[i].a >= 0) close(P[i].a);
	if (P[i].b >= 0) close(P[i].b);
	P[i].a = P[i].b = -1;
}

static int copy(int from, int to) {
	char buf[16384];
	ssize_t n = read(from, buf, sizeof buf);
	if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) return 0;
	if (n <= 0) return -1;
	for (ssize_t off = 0; off < n;) {
		ssize_t w = write(to, buf + off, n - off);
		if (w < 0) { if (errno == EAGAIN) { usleep(1000); continue; } return -1; }
		off += w;
	}
	return 0;
}

static int open_link(const char *url) {
	int s = connect_lo(LISTEN_PORT);
	if (s < 0 || strpbrk(url, "\r\n\033\007")) return 1;
	return dprintf(s, "OPEN %s\n", url) < 0;
}

int main(int argc, char **argv) {
	if (argc > 1 && strstr(argv[0], "lilliput-open")) return open_link(argv[argc - 1]);
	const char *proxy = "http://192.168.127.253:80";
	int i = 1;
	for (; i < argc; i++) {
		if (!strcmp(argv[i], "--")) { i++; break; }
		else if (!strcmp(argv[i], "--proxy") && i + 1 < argc) proxy = argv[++i];
		else if (!strcmp(argv[i], "--scan-from") && i + 1 < argc) scan_from = atoi(argv[++i]);
		else if (!strcmp(argv[i], "--scan-count") && i + 1 < argc) scan_count = atoi(argv[++i]);
		else if (!strcmp(argv[i], "--size") && i + 1 < argc) { // COLSxROWS of the page's terminal
			struct winsize ws = {0};
			if (sscanf(argv[++i], "%hux%hu", &ws.ws_col, &ws.ws_row) == 2) ioctl(0, TIOCSWINSZ, &ws);
		}
		else if (!strcmp(argv[i], "--debug")) debug = 1;
		else if (!strcmp(argv[i], "--env") && i + 1 < argc) putenv(argv[++i]);
		else break;
	}
	if (i >= argc) { fprintf(stderr, "usage: lilliput-helper [opts] -- /agent args...\n"); return 2; }
	signal(SIGPIPE, SIG_IGN);
	setenv("BROWSER", "/lilliput-open", 0);

	if (strcmp(proxy, "none")) {
		setenv("HTTPS_PROXY", proxy, 1); setenv("https_proxy", proxy, 1);
		setenv("HTTP_PROXY", proxy, 1);  setenv("http_proxy", proxy, 1);
		setenv("NO_PROXY", "127.0.0.1,localhost", 1); setenv("no_proxy", "127.0.0.1,localhost", 1);
	}

	int ls = socket(AF_INET, SOCK_STREAM, 0);
	int one = 1; setsockopt(ls, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
	struct sockaddr_in la = { .sin_family = AF_INET, .sin_port = htons(LISTEN_PORT) };
	la.sin_addr.s_addr = htonl(INADDR_ANY);
	if (bind(ls, (void *)&la, sizeof la) < 0 || listen(ls, 16) < 0) { perror("lilliput-helper: listen"); return 3; }
	set_nb(ls);
	for (int k = 0; k < MAXC; k++) P[k].a = P[k].b = -1;

	pid_t child;
	int rc = posix_spawn(&child, argv[i], NULL, NULL, argv + i, environ);
	if (rc) { fprintf(stderr, "lilliput-helper: spawn %s: %s\n", argv[i], strerror(rc)); return 4; }
	if (debug) fprintf(stderr, "[lilliput-helper] relay on :%d, proxy %s, agent pid %d\n", LISTEN_PORT, proxy, child);

	time_t exited_at = 0; int rc_exit = 0;
	for (;;) {
		int st;
		if (exited_at) {
			// keep relaying briefly so the agent's last reply (e.g. the
			// "signed in" page) reaches the browser before the VM halts
			struct timespec now; clock_gettime(CLOCK_MONOTONIC, &now);
			if (now.tv_sec - exited_at >= 3) return rc_exit;
		} else if (waitpid(child, &st, WNOHANG) == child) {
			rc_exit = WIFEXITED(st) ? WEXITSTATUS(st) : 128 + WTERMSIG(st);
			struct timespec now; clock_gettime(CLOCK_MONOTONIC, &now);
			exited_at = now.tv_sec ? now.tv_sec : 1;
		}

		struct pollfd fds[1 + 2 * MAXC]; int idx[1 + 2 * MAXC]; int nf = 0;
		fds[nf].fd = ls; fds[nf].events = POLLIN; idx[nf++] = -1;
		for (int k = 0; k < MAXC; k++) {
			if (P[k].a < 0) continue;
			fds[nf].fd = P[k].a; fds[nf].events = POLLIN; idx[nf++] = k;
			if (P[k].b >= 0) { fds[nf].fd = P[k].b; fds[nf].events = POLLIN; idx[nf++] = 1000 + k; }
		}
		// Unikraft's poll() did not report POLLIN for data arriving on an
		// accepted socket (only the peer's FIN), so poll is just a short
		// sleep here and every socket is tried non-blocking each round.
		poll(fds, nf, 20);
		for (int f = 0; f < nf; f++) {
			if (idx[f] == -1) {
				int c = accept(ls, NULL, NULL);
				if (c < 0) continue;
				int k; for (k = 0; k < MAXC && P[k].a >= 0; k++);
				if (k == MAXC) { close(c); continue; }
				set_nb(c);
				P[k].a = c; P[k].b = -1; P[k].hdr = 1; P[k].linelen = 0;
				continue;
			}
			int k = idx[f] % 1000, side_b = idx[f] >= 1000;
			if (P[k].a < 0) continue;
			if (!side_b && P[k].hdr) { // read the first line one byte at a time
				char ch; ssize_t n;
				while ((n = read(P[k].a, &ch, 1)) == 1 && ch != '\n')
					if (P[k].linelen < (int)sizeof P[k].line - 1) P[k].line[P[k].linelen++] = ch;
				if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) continue;
				if (n <= 0) { drop(k); continue; }
				P[k].line[P[k].linelen] = 0; P[k].hdr = 0;
				if (!strcmp(P[k].line, "SCAN")) { fcntl(P[k].a, F_SETFL, fcntl(P[k].a, F_GETFL) & ~O_NONBLOCK); do_scan(P[k].a); drop(k); continue; }
				if (!strncmp(P[k].line, "OPEN ", 5)) { dprintf(1, "\033]7777;%s\007", P[k].line + 5); drop(k); continue; }
				int port = atoi(P[k].line);
				P[k].b = (port > 0 && port < 65536) ? connect_lo(port) : -1;
				if (P[k].b < 0) { drop(k); continue; }
				set_nb(P[k].b);
				if (debug) fprintf(stderr, "[lilliput-helper] callback -> 127.0.0.1:%d\n", port);
				continue;
			}
			if (side_b ? copy(P[k].b, P[k].a) : copy(P[k].a, P[k].b)) drop(k);
		}
	}
}
