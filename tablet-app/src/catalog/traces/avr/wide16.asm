;# 16 bits with an 8-bit processor
;% r25 r24 r19 r18 SREG
      ldi  r24, low(1000) ;@ 1000 = 3 * 256 + 232. The low byte,
      ldi  r25, high(1000) ;@ and the high byte.
      ldi  r18, low(500)
      ldi  r19, high(500)
      add  r24, r18       ;@ First the low bytes: 232 + 244 = 476. 220 is left, C = 1.
      adc  r25, r19       ;@ Then the high bytes with the carry: 3 + 1 + 1 = 5. So 5 * 256 + 220 = 1500.
      subi r24, 1         ;@ Subtract 1: the low byte,
      sbci r25, 0         ;@ and the high byte with the borrow.
      adiw r24, 10        ;@ Add a small constant to the pair r25:r24 at once.
      lsl  r24            ;@ Double: the top bit of the low byte falls into C,
      rol  r25            ;@ and from there into the high byte.
end:  rjmp end
