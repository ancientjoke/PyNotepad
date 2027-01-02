;# A table in the program memory
;% Z r16 PORTA
      ldi  r17, 0xFF
      out  DDRA, r17
      ldi  r16, 2         ;@ We want entry number 2.
      ldi  ZL, low(table * 2) ;@ Labels in the program memory count words, lpm counts bytes: times 2.
      ldi  ZH, high(table * 2)
      add  ZL, r16        ;@ Go to the entry: address + index.
      clr  r17
      adc  ZH, r17        ;@ With the carry into the high byte.
      lpm  r16, Z         ;@ Load from the program memory. ld would read the RAM instead.
      out  PORTA, r16     ;@ 0x5B shows a 2.
end:  rjmp end
table: .db 0x3F, 0x06, 0x5B, 0x4F
