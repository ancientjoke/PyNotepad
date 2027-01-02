;# Variables in memory and the pointer X
;% X r16 0x0100:4
      ldi  r16, 7
      sts  0x0100, r16    ;@ Store directly at an address. The RAM begins at 0x0100.
      ldi  XL, low(0x0101) ;@ X is the pair r27:r26. It gets the address 0x0101,
      ldi  XH, high(0x0101) ;@ one byte after the other.
      ldi  r16, 8
      st   X+, r16        ;@ Store where X points to, then X goes one further: *p++ = 8.
      ldi  r16, 9
      st   X+, r16
      lds  r16, 0x0100    ;@ Load directly from an address.
      ld   r16, -X        ;@ First one back, then load: *--p.
      inc  r16
      st   X, r16         ;@ Write it back to the same place.
end:  rjmp end
