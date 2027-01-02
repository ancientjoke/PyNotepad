//# Send a text over the serial line
//% UBRR0 UCSR0A.UDRE0
//% steps 16
#include <avr/io.h>

int main(void) {
    UBRR0 = 51; //@ 8 000 000 / (16 * 9600) - 1 = 51: 9600 bits per second.
    UCSR0B = (1 << TXEN0); //@ Switch the sender on.
    char text[] = "Hi!";
    char *p = text;
    while (*p != '\0') { //@ Until the 0 at the end of the text.
        while (!(UCSR0A & (1 << UDRE0))) { //@ Is the register free for the next letter?
        }
        UDR0 = *p; //@ Put one letter in. The chip sends its 8 bits by itself.
        p++; //@ On to the next letter.
    }
    while (1) {
    }
}
