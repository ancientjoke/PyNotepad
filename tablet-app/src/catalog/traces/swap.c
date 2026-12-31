//# Exchange two variables through their addresses
#include <stdio.h>

void swap(int *a, int *b) {
    int saved = *a; //@ Follow the arrow a to x and take the 3.
    *a = *b; //@ Follow b to y, take the 8, and put it where a points.
    *b = saved; //@ Put the saved 3 where b points.
} //@ The frame of swap disappears. What it changed in main stays.

int main(void) {
    int x = 3;
    int y = 8;
    swap(&x, &y); //@ The two addresses are copied into a and b.
    printf("%d %d\n", x, y);
    return 0;
}
