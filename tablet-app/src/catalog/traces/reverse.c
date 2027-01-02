//# Turn a text round in its place
#include <stdio.h>
#include <string.h>

int main(void) {
    char s[] = "code";
    int i = 0;
    int k = strlen(s) - 1; //@ The last letter, not the 0 behind it.
    while (i < k) { //@ Until both meet in the middle.
        char saved = s[i]; //@ Exchange needs a third place.
        s[i] = s[k];
        s[k] = saved;
        i++; //@ One from the left,
        k--; //@ one from the right.
    }
    printf("%s\n", s);
    return 0;
}
