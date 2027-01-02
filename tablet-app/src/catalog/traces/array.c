//# The largest value of an array
#include <stdio.h>

int main(void) {
    int a[5] = {3, 8, 2, 9, 4}; //@ Five numbers side by side.
    int max = a[0]; //@ Begin with the first one, not with 0: all could be negative.
    for (int i = 1; i < 5; i++) { //@ From the second to the last: index 4, not 5.
        if (a[i] > max) { //@ Is this one larger than the largest so far?
            max = a[i]; //@ Yes: remember it.
        }
    }
    printf("%d\n", max);
    return 0;
}
