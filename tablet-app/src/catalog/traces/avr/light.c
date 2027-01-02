//# A traffic light: state machine
//% PORTB=leds
//% steps 38
#include <avr/io.h>

typedef enum { RED, GREEN, YELLOW } State;

int main(void) {
    DDRB = 0xFF;
    State state = RED;
    uint8_t left = 2;
    while (1) {
        switch (state) { //@ What to do depends on the state.
        case RED:
            PORTB = (1 << 2);
            break;
        case GREEN:
            PORTB = (1 << 0);
            break;
        case YELLOW:
            PORTB = (1 << 1);
            break;
        }
        left--; //@ One unit of time has passed.
        if (left == 0) { //@ Time for the next state?
            state = (state == YELLOW) ? RED : state + 1; //@ RED, GREEN, YELLOW, and round again.
            left = (state == YELLOW) ? 1 : 2; //@ Yellow is shorter.
        }
    }
}
