//# Copy a text with two pointers
#include <stdio.h>

void copy(char *to, const char *from) {
    while ((*to = *from) != '\0') { //@ Copy one character. Was it the 0?
        to++; //@ Both arrows move on by one character.
        from++;
    }
} //@ The 0 was copied as well, so the target is a complete string.

int main(void) {
    char word[] = "cat";
    char twin[6] = "-----";
    copy(twin, word); //@ The arrays arrive as addresses of their first characters.
    printf("%s\n", twin);
    return 0;
}
