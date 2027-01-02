;# The flags after a calculation
;% r16 SREG
      ldi  r16, 200       ;@ ldi does not touch the flags.
      ldi  r17, 100
      add  r16, r17       ;@ 300 does not fit: 44 is left, and the carry C becomes 1.
      ldi  r16, 100
      add  r16, r17       ;@ 200 fits, so C = 0. But with a sign it is 100 + 100 = -56: V = 1, N = 1.
      ldi  r16, 5
      subi r16, 5         ;@ The result is 0: Z = 1.
      subi r16, 1         ;@ 0 - 1 = 255 and one had to borrow: C = 1. N = 1, because bit 7 is 1.
      ldi  r16, 7
      cpi  r16, 7         ;@ Compare = subtract, but throw the result away. Only the flags stay: Z = 1.
      cpi  r16, 9         ;@ 7 - 9 borrows: C = 1 means "smaller" (without sign).
end:  rjmp end
