#include <stdio.h>
#include <errno.h>
#include <string.h>
#include <sys/ioctl.h>
#include <asm/termbits.h>

_Static_assert(sizeof(struct termios2)==44,"Incorrect ABI size");
int main(void){

  struct termios2 t = {0};

  printf("termios2 size: %zu\n" ,sizeof(t));
  printf("TCGETS2: 0x%lx\n",(unsigned long)TCGETS2);

  if(ioctl(0,TCGETS2,&t)==-1){
       printf("TCGETS2 failed: %s (%d)\n",strerror(errno),errno);
     return 1;
   }
    
    printf("TCGETS2 successful\n");
    printf("Input speed: %u\n", t.c_ispeed);
    printf("Output speed: %u\n", t.c_ospeed);
  return  0;
}
