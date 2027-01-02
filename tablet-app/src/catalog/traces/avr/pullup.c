//# Input with pull-up: pressed means 0
//% DDRC PORTC PINC PORTB=leds
//% steps 14
#include <avr/io.h>

int main(void) {
    DDRB = 0xFF;
    DDRC &= ~(1 << 2); //@ Pin C2 is an input.
    PORTC |= (1 << 2); //@ For an input, a 1 in PORT switches on the pull-up resistor: open means 1.
    while (1) {
        if (!(PINC & (1 << 2))) { //< PINC=0b00000000 //@ The button connects the pin with ground: bit 2 is 0. So ask with `!`.
            PORTB |= (1 << 0);
        }
        if (PINC & (1 << 2)) { //< PINC=0b00000100 //@ Released: the resistor pulls the pin up to 1.
            PORTB &= ~(1 << 0);
        }
    }
}
