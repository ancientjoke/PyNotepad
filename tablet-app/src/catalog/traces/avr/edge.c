//# Count presses: now and before
//% PINA PORTB=leds
//% steps 25
#include <avr/io.h>

int main(void) {
    DDRB = 0xFF;
    uint8_t before = 0;
    uint8_t count = 0;
    while (1) {
        uint8_t now = PINA; //< PINA=1 //@ Pressed.
        uint8_t pressed = now & ~before; //@ 1 only where it is pressed now and was not before.
        if (pressed & 1) {
            count++; //@ This happens once for each press, however long it lasts.
        }
        before = now; //@ For the next round, now is the past.
        now = PINA; //< PINA=0 //@ Released again.
        pressed = now & ~before; //@ Going from 1 to 0 gives no 1 here.
        before = now;
        PORTB = count;
    }
}
