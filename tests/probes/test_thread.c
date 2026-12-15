#include <stdio.h>
#include <pthread.h>
void *worker(void *arg)
{

printf("Worker thread: running\n");
  return NULL;
}

int main(){


pthread_t thread;

printf("Main thread: started\n");

int result=pthread_create(&thread,NULL,worker,NULL);

if(result!=0){
printf("Thread creation failed",result);
return 1;
}
pthread_join(thread,NULL);
printf("Main thread: worker completed\n");

return 0;
}
