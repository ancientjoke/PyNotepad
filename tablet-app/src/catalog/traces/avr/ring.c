//# A ring buffer: put in here, take out there
//% PORTB=leds
//% steps 40
#include <avr/io.h>

volatile uint8_t buffer[4];
volatile uint8_t head = 0;
volatile uint8_t tail = 0;

void put(uint8_t byte) {
    buffer[tail] = byte; //@ Into the free place,
    tail = (tail + 1) & 3; //@ then one further. & 3 makes 4 to 0 again: cheaper than % 4.
}

uint8_t take(void) {
    uint8_t byte = buffer[head]; //@ The oldest one.
    head = (head + 1) & 3;
    return byte;
}

int main(void) {
    DDRB = 0xFF;
    put(5);
    put(6);
    put(7);
    PORTB = take();
    put(8);
    put(9); //@ tail has gone round and uses the place that was emptied.
    PORTB = take();
    while (1) {
    }
}
