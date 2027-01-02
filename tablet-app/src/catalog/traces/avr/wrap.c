//# What does not fit into 8 bits
//% PORTB=leds
//% steps 10
#include <avr/io.h>

int main(void) {
    DDRB = 0xFF;
    uint8_t a = 250;
    a = a + 10; //@ 260 = 1 0000 0100. The ninth bit is lost: 4 is left.
    uint8_t b = 0;
    b--; //@ 0 - 1 turns over to 255.
    int8_t c = 0xF0; //@ The same bits 1111 0000, but signed: the top bit counts -128. That is -16.
    uint16_t d = 250 + 10; //@ 16 bits are enough for 260.
    PORTB = d; //@ Only the lower 8 bits fit into the register.
    while (1) {
    }
}
