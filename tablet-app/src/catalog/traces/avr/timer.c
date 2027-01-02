//# A timer counts by itself
//% TCCR1B OCR1A TIFR1.OCF1A PORTB=leds
//% steps 26
#include <avr/io.h>

int main(void) {
    DDRB = 0xFF;
    OCR1A = 99; //@ Count from 0 to 99: 100 steps.
    TCCR1B = (1 << WGM12) | (1 << CS10); //@ CTC mode, prescaler 1: from now on TCNT1 runs without us.
    while (1) {
        while (!(TIFR1 & (1 << OCF1A))) { //@ Has the timer reached OCR1A? It sets the flag OCF1A by itself.
        }
        TIFR1 = (1 << OCF1A); //@ Writing a 1 clears the flag. That is how it is for all flags in this register.
        PORTB ^= (1 << 0);
    }
}
