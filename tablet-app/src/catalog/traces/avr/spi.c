//# SPI: a byte to another chip
//% SPCR0 SPSR0.SPIF0 SPDR0 PORTB
//% steps 16
#include <avr/io.h>

int main(void) {
    DDRB = (1 << 4) | (1 << 5) | (1 << 7); //@ Select, data out and clock are outputs.
    SPCR0 = (1 << SPE0) | (1 << MSTR0) | (1 << SPR00); //@ SPI on, we give the clock: 8 MHz / 16.
    PORTB &= ~(1 << 4); //@ Select low: the other chip listens.
    SPDR0 = 0x26; //@ Writing starts the sending of 8 bits.
    while (!(SPSR0 & (1 << SPIF0))) { //@ Wait until all 8 are out.
    }
    PORTB |= (1 << 4); //@ Select high: this was the message.
    while (1) {
    }
}
