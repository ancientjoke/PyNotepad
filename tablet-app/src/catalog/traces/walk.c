//# A pointer walks through an array
#include <stdio.h>

int main(void) {
    int list[4] = {10, 20, 30, 40};
    int *end = list + 4; //@ One place behind the last element. It is only an end mark.
    int sum = 0;
    for (int *p = list; p < end; p++) { //@ p + 1 is the next element, 4 bytes further on.
        sum += *p; //@ Take what p points to.
    }
    printf("%d\n", sum);
    return 0;
}
