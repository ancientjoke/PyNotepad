//# Set, clear and flip one bit of a port
//% DDRB PORTB=leds
//% steps 8
#include <avr/io.h>

int main(void) {
    DDRB = 0xFF; //@ All 8 pins of port B become outputs.
    PORTB = (1 << 3); //@ 1 << 3 is 00001000: LED 3 on, all others off.
    PORTB |= (1 << 5); //@ OR: bit 5 comes on, bit 3 stays as it was.
    PORTB |= (1 << 0) | (1 << 7); //@ Two bits with one mask.
    PORTB &= ~(1 << 3); //@ The mask is 11110111: only bit 3 goes off.
    PORTB ^= (1 << 5); //@ XOR turns bit 5 round: it was on, now off.
    PORTB ^= (1 << 5); //@ And round again: on.
    while (1) {
    }
}
