//# A ring: first in, first out
#include <stdio.h>

int main(void) {
    int ring[4] = {0};
    int head = 0; //@ Where the next one is taken out.
    int tail = 0; //@ Where the next one is put in.
    int got = 0;
    for (int i = 1; i <= 6; i++) {
        ring[tail] = 10 * i; //@ Put in at the end.
        tail = (tail + 1) % 4; //@ After place 3 comes place 0 again.
        if (i > 2) {
            got = ring[head]; //@ Take out the oldest one.
            head = (head + 1) % 4;
        }
    }
    printf("%d\n", got); //@ Six went in, four came out, in the same order.
    return 0;
}
