//# Ask one button: PINA & mask
//% PINA PORTB=leds
//% steps 16
#include <avr/io.h>

int main(void) {
    DDRA = 0; //@ Port A: inputs.
    DDRB = 0xFF;
    while (1) {
        uint8_t now = PINA; //< PINA=0b00000110 //@ Read all 8 pins at once. Buttons 1 and 2 are pressed.
        if (now & (1 << 2)) { //@ 00000110 & 00000100 = 00000100: not zero, so true.
            PORTB |= (1 << 0);
        } else {
            PORTB &= ~(1 << 0);
        }
        now = PINA; //< PINA=0b00000010 //@ Button 2 has been released.
        if (!(now & (1 << 2))) { //@ 00000010 & 00000100 = 0, and !0 is true.
            PORTB &= ~(1 << 0);
        }
        PORTB ^= (1 << 7);
    }
}
