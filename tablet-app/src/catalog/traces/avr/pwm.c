//# Half bright: pulse width modulation
//% TCCR0A TCCR0B OCR0A
//% steps 12
#include <avr/io.h>

int main(void) {
    DDRB |= (1 << 3); //@ OC0A is pin B3: it has to be an output.
    TCCR0A = (1 << COM0A1) | (1 << WGM01) | (1 << WGM00); //@ Fast PWM, on from 0 until OCR0A.
    TCCR0B = (1 << CS01); //@ Prescaler 8: 8 MHz / 8 / 256 = 3906 Hz.
    OCR0A = 63; //@ (63 + 1) / 256 = 25 % of the time on.
    OCR0A = 127; //@ 50 %
    for (uint8_t percent = 0; percent <= 100; percent += 50) {
        OCR0A = (uint16_t)percent * 255 / 100; //@ The product reaches 25 500: 16 bits are needed in between.
    }
    while (1) {
    }
}
