//# A digit: the table of the seven segments
//% PORTA=seg
//% steps 22
#include <avr/io.h>

const uint8_t digits[10] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};

int main(void) {
    DDRA = 0xFF;
    for (uint8_t n = 0; n < 10; n++) {
        PORTA = digits[n]; //@ Bit 0 is segment a, bit 6 is segment g. The table turns the number into its picture.
    }
    while (1) {
    }
}
