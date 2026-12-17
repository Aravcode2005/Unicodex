
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#include <unistd.h>
#include <sys/socket.h>
#include <arpa/inet.h>

int main(int argc, char **argv)
{
    setbuf(stdout, NULL);

    if (argc != 3) {
        printf("Usage: netprobe IP PORT\n");
        return 1;
    }

    printf("[NET] Starting network probe\n");

    int fd = socket(AF_INET, SOCK_STREAM, 0);

    if (fd < 0) {
        perror("[FAIL] socket");
        return 1;
    }

    printf("[PASS] Socket created: fd=%d\n", fd);

    struct sockaddr_in addr = {0};

    addr.sin_family = AF_INET;
    addr.sin_port = htons(atoi(argv[2]));

    if (inet_pton(AF_INET, argv[1],
                  &addr.sin_addr) != 1) {
        printf("[FAIL] Invalid IPv4 address\n");
        close(fd);
        return 1;
    }

    printf("[NET] Connecting to %s:%s\n",
           argv[1], argv[2]);

    if (connect(fd, (struct sockaddr *)&addr,
                sizeof(addr)) < 0) {
        perror("[FAIL] connect");
        close(fd);
        return 1;
    }

    printf("[PASS] TCP connection established!\n");

    close(fd);

    printf("[PASS] Network probe completed\n");

    return 0;
}
