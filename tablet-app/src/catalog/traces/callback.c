//# A function as a value
#include <stdio.h>

int square(int n) {
    return n * n;
}

int negate(int n) {
    return -n;
}

void apply(int *a, int n, int (*f)(int)) {
    for (int i = 0; i < n; i++) {
        a[i] = f(a[i]); //@ Call the function that f points to. apply does not know which one it is.
    }
}

int main(void) {
    int a[3] = {1, 2, 3};
    apply(a, 3, square); //@ The name without brackets is the address of the function.
    apply(a, 3, negate);
    printf("%d %d %d\n", a[0], a[1], a[2]);
    return 0;
}
