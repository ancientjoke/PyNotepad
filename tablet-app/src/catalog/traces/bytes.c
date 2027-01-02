//# An int seen as four bytes
#include <stdio.h>

int main(void) {
    unsigned n = 0x01020304;
    unsigned char *p = (unsigned char *)&n; //@ The same address, but now one byte at a time.
    unsigned char b[4];
    for (int i = 0; i < 4; i++) {
        b[i] = p[i]; //@ The lowest byte lies first: 4, then 3, 2, 1 (little endian).
    }
    unsigned back = 0;
    for (int i = 3; i >= 0; i--) {
        back = (back << 8) | b[i]; //@ Shift up by one byte, put the next one in below.
    }
    printf("%d %x\n", b[0], back);
    return 0;
}
