//# A function gets a copy, or an address
#include <stdio.h>

void by_value(int n) {
    n = 99; //@ Only the copy in this frame changes.
}

void by_address(int *p) {
    *p = 99; //@ Follow the arrow: this is the x of main.
}

int main(void) {
    int x = 5;
    by_value(x); //@ The value 5 is copied into n.
    printf("%d\n", x); //@ Nothing has happened to x.
    by_address(&x); //@ The address of x is copied into p.
    printf("%d\n", x);
    return 0;
}
