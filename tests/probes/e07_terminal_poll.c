#include <stdio.h>
#include <unistd.h>
#include <poll.h>
#include <errno.h>
#include <time.h>


int main(void){

  printf("E07: Terminal readiness test\n");
  printf("isatty: %d\n" ,isatty(STDIN_FILENO));
  printf("Do not press any keys.\n");


   for (int i = 0; i < 5; i++) {
        struct pollfd pfd = {
            .fd = STDIN_FILENO,
            .events = POLLIN,
            .revents = 0
        };

        errno = 0;
        int rc = poll(&pfd, 1, 100);

        printf("Test %d: rc=%d revents=0x%x errno=%d\n",
               i + 1, rc, pfd.revents, errno);
    }
  

     return 0;
}
