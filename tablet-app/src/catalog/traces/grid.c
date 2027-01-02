//# A table: two loops, one inside the other
#include <stdio.h>

int main(void) {
    int m[2][3] = {{1, 2, 3}, {4, 5, 6}}; //@ Two rows with three columns. In memory all six lie in one row.
    int sum[2] = {0, 0};
    for (int i = 0; i < 2; i++) { //@ Outer loop: the row.
        for (int j = 0; j < 3; j++) { //@ Inner loop: runs through all columns for each row.
            sum[i] += m[i][j]; //@ Element number i * 3 + j.
        }
    }
    printf("%d %d\n", sum[0], sum[1]);
    return 0;
}
