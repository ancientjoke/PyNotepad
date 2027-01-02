//# An array that grows: what realloc does
#include <stdio.h>
#include <stdlib.h>

int main(void) {
    int room = 2;
    int used = 0;
    int *a = malloc(room * sizeof *a); //@ Room for two.
    for (int value = 10; value <= 30; value += 10) {
        if (used == room) { //@ Full?
            int *more = malloc(2 * room * sizeof *more); //@ A new block, twice as large.
            for (int i = 0; i < used; i++) {
                more[i] = a[i]; //@ Take the old values along.
            }
            free(a); //@ The old block is no longer needed.
            a = more; //@ From now on a points to the new one.
            room *= 2;
        }
        a[used] = value; //@ Behind the last used place.
        used++;
    }
    printf("%d %d\n", used, room);
    free(a);
    return 0;
}
