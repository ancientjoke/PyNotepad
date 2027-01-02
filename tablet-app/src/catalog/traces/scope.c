//# static: a local variable that stays
//% total next::count
#include <stdio.h>

int total = 100;

int next(void) {
    static int count = 0; //@ Set to 0 once, when the program starts. Not at each call.
    int fresh = 0; //@ An ordinary local variable begins anew at each call.
    count++; //@ count keeps its value from call to call.
    fresh++;
    total += count; //@ A global variable: every function may change it.
    return fresh;
}

int main(void) {
    next();
    next();
    int last = next();
    printf("%d %d\n", last, total); //@ fresh was 1 each time. total: 100 + 1 + 2 + 3.
    return 0;
}
