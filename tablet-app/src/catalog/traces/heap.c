//# malloc, two pointers, free
#include <stdio.h>
#include <stdlib.h>

int main(void) {
    int *list = malloc(3 * sizeof(int)); //@ A block on the heap. Only its address is in the variable.
    for (int i = 0; i < 3; i++) {
        list[i] = i * i;
    }
    int *second = &list[1]; //@ A second arrow into the same block.
    printf("%d\n", *second);
    free(list); //@ The block is given back. Both arrows still point there!
    list = NULL; //@ Now list is honest again. second is still dangling.
    second = NULL;
    return 0;
}
