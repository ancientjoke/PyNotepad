//# Take a byte apart and put it together
//% PORTB=leds
//% steps 9
#include <avr/io.h>

int main(void) {
    DDRB = 0xFF;
    uint8_t value = 0xA7; //@ 1010 0111
    uint8_t high = value >> 4; //@ The upper four bits move down: 0000 1010.
    uint8_t low = value & 0x0F; //@ The mask 0000 1111 lets only the lower four through: 0000 0111.
    uint8_t turned = (low << 4) | high; //@ Low goes up, high stays below, OR puts them together.
    PORTB = turned;
    while (1) {
    }
}
