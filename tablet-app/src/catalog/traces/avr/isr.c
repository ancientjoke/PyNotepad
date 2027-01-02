//# An interrupt comes in between
//% SREG.SREG_I PORTB=leds
//% steps 27
#include <avr/interrupt.h>
#include <avr/io.h>

volatile uint8_t ticks = 0;

ISR(TIMER1_COMPA_vect) {
    ticks++; //@ The timer has reached OCR1A, and the chip has jumped here by itself. Bit I is 0: nobody disturbs.
} //@ Back to exactly the place where main was interrupted. Bit I is 1 again.

int main(void) {
    DDRB = 0xFF;
    OCR1A = 3999;
    TIMSK1 = (1 << OCIE1A); //@ The timer may interrupt when it reaches OCR1A.
    TCCR1B = (1 << WGM12) | (1 << CS10); //@ It runs: every 4000 cycles, 0.5 ms.
    sei(); //@ Bit I of SREG: interrupts are allowed from now on.
    while (1) { //@ main goes round and round here, many thousand times.
        uint8_t now = ticks; //@ volatile: ticks is really read from memory in each round.
        PORTB = now;
    }
}
