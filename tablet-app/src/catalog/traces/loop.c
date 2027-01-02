//# A for loop: start, test, body, step
#include <stdio.h>

int main(void) {
    int sum = 0;
    for (int i = 1; i <= 4; i++) { //@ Start once. Then before each round: is i <= 4? After each round: i++.
        sum += i; //@ sum = sum + i.
    }
    printf("%d\n", sum); //@ i was 5, the test failed, the loop is over. i no longer exists here.
    return 0;
}
