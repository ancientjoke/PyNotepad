//# Recursion: each call has its own frame
#include <stdio.h>

int factorial(int n) {
    if (n == 0) { //@ The simple case ends the chain.
        return 1; //@ Now the frames disappear again, one after the other.
    }
    return n * factorial(n - 1); //@ The result needs a further call. This frame has to wait.
}

int main(void) {
    int result = factorial(3); //@ A new frame for factorial is put on the stack.
    printf("%d\n", result);
    return 0;
}
