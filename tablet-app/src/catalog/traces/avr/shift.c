//# A running light: shift one bit
//% PORTB=leds
//% steps 30
#include <avr/io.h>

int main(void) {
    DDRB = 0xFF;
    uint8_t light = 1; //@ 00000001: one light on the right.
    for (uint8_t i = 0; i < 7; i++) {
        PORTB = light; //@ Put the pattern on the pins.
        light <<= 1; //@ One place to the left. From the right comes a 0.
    }
    while (1) {
    }
}
