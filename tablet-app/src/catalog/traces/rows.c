//# A table on the heap: an array of pointers to rows
#include <stdio.h>
#include <stdlib.h>

int main(void) {
    int **m = malloc(2 * sizeof *m); //@ First the pointers: one for each row.
    for (int i = 0; i < 2; i++) {
        m[i] = malloc(3 * sizeof **m); //@ Then each row for itself.
        for (int j = 0; j < 3; j++) {
            m[i][j] = 10 * i + j; //@ First arrow to the row, then to the element.
        }
    }
    printf("%d\n", m[1][2]);
    for (int i = 0; i < 2; i++) {
        free(m[i]); //@ Give back the rows first ...
    }
    free(m); //@ ... and last the array that knows where they are.
    return 0;
}
