//# Measure a voltage
//% ADMUX ADCSRA ADCSRA.ADSC ADC PORTB=leds
//% steps 11
#include <avr/io.h>

int main(void) {
    DDRB = 0xFF;
    ADMUX = (1 << REFS0) | 3; //@ Compare with 5 V, measure at pin A3.
    ADCSRA = (1 << ADEN) | (1 << ADPS2) | (1 << ADPS1); //@ Switch on. Clock 8 MHz / 64 = 125 kHz.
    ADCSRA |= (1 << ADSC); //@ Start one measurement.
    while (ADCSRA & (1 << ADSC)) { //@ The chip clears the bit when it is finished.
    }
    uint16_t value = ADC; //@ 0 to 1023. Here 614.
    uint16_t millivolts = value * 5000UL / 1024; //< value=614 ADCL=0x66 ADCH=0x02 //@ 614 / 1024 of 5 V.
    PORTB = value >> 2; //@ The upper 8 of the 10 bits.
    while (1) {
    }
}
