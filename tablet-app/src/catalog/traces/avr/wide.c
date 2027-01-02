//# 16 bits: two registers at once
//% OCR1A OCR1AH OCR1AL
//% steps 8
#include <avr/io.h>

int main(void) {
    uint16_t top = 1000; //@ 1000 = 3 * 256 + 232.
    OCR1A = top; //@ The compiler writes the high byte first, then the low one. Both take effect together.
    uint8_t high = OCR1A >> 8; //@ 3
    uint8_t low = OCR1A & 0xFF; //@ 232
    top = (high << 8) | low; //@ And back together.
    OCR1A = top / 2;
    while (1) {
    }
}
