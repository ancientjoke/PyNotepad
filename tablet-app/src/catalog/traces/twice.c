//# A pointer to a pointer
#include <stdio.h>

void choose(int **where, int *other) {
    *where = other; //@ One star: the pointer of the caller. It now shows to another variable.
    **where = 50; //@ Two stars: through both arrows to the number.
}

int main(void) {
    int a = 1;
    int b = 2;
    int *p = &a; //@ p points to a.
    *p = 10; //@ Through the arrow: a becomes 10.
    choose(&p, &b); //@ So that the function can change p itself, it gets the address of p.
    printf("%d %d %d\n", a, b, *p);
    return 0;
}
