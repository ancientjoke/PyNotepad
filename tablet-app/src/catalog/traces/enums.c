//# enum and switch: a small state machine
#include <stdio.h>

typedef enum { IDLE, RUN, DONE } State;

int main(void) {
    State state = IDLE; //@ Behind the names are the numbers 0, 1, 2.
    int work = 2;
    while (state != DONE) {
        switch (state) { //@ Jump to the case with this value.
        case IDLE:
            state = RUN; //@ The next round will land in another case.
            break; //@ Without break it would run on into the next case.
        case RUN:
            work--;
            if (work == 0) {
                state = DONE;
            }
            break;
        case DONE:
            break;
        }
    }
    printf("%d %d\n", state, work);
    return 0;
}
