//# Types: what fits into a variable
#include <stdio.h>

int main(void) {
    int a = 7; //@ Four bytes with the number 7.
    int b = a / 2; //@ Both are `int`: the fraction is cut off.
    double c = a / 2; //@ Still `int` divided by `int`: 3. Only then it becomes 3.0.
    double d = a / 2.0; //@ One `double` is enough: now 3.5.
    unsigned char e = 250; //@ One byte holds 0 to 255.
    e += 10; //@ 260 does not fit: 260 - 256 = 4 is left.
    char f = 'A'; //@ A letter is a small number: 65.
    f += 2; //@ 67 is the letter C.
    int g = '7' - '0'; //@ 55 - 48: this is how a digit becomes a number.
    printf("%d %.1f %.1f %d %c %d\n", b, c, d, e, f, g);
    return 0;
}
