//# Insertion sort: put each one into its place
#include <stdio.h>

int main(void) {
    int a[4] = {7, 3, 9, 1};
    for (int i = 1; i < 4; i++) { //@ Everything left of i is already in order.
        int now = a[i]; //@ Take this one out.
        int k = i;
        while (k > 0 && a[k - 1] > now) { //@ Is the left neighbour larger?
            a[k] = a[k - 1]; //@ Then it moves one to the right.
            k--;
        }
        a[k] = now; //@ Here it belongs.
    }
    printf("%d %d %d %d\n", a[0], a[1], a[2], a[3]);
    return 0;
}
