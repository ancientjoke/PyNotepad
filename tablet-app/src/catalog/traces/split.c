//# Cut a line into words by writing zeros
#include <stdio.h>

int main(void) {
    char line[] = "ab c d"; //@ One array of char, with a 0 at the end.
    char *words[3];
    int n = 0;
    char *p = line;
    while (*p != '\0') { //@ Until the end of the text.
        words[n] = p; //@ A word begins here: remember the address, copy nothing.
        n++;
        while (*p != ' ' && *p != '\0') { //@ Walk to the space or the end.
            p++;
        }
        if (*p == ' ') {
            *p = '\0'; //@ The space becomes a 0: the word ends here.
            p++;
        }
    }
    printf("%d %s\n", n, words[1]);
    return 0;
}
