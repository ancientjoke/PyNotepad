//# Binary search: halve what is left
#include <stdio.h>

int find(const int *a, int n, int wanted) {
    int low = 0;
    int high = n - 1;
    while (low <= high) { //@ Something is left between low and high.
        int middle = (low + high) / 2; //@ Look exactly in the middle.
        if (a[middle] == wanted) { //@ Found?
            return middle;
        }
        if (a[middle] < wanted) { //@ Too small: it can only be on the right.
            low = middle + 1;
        } else {
            high = middle - 1; //@ Too large: it can only be on the left.
        }
    }
    return -1;
}

int main(void) {
    int a[7] = {2, 5, 8, 12, 16, 23, 38}; //@ The array has to be sorted.
    int place = find(a, 7, 23);
    printf("%d\n", place);
    return 0;
}
