;# Single bits: set, clear, ask
;% PINC PORTB r16
      sbi  DDRB, 0        ;@ Set one bit of a register. Works for the 32 lowest ones, as all ports are.
      sbi  PORTB, 0       ;@ LED 0 on. Nothing else changes.
      in   r16, PORTB     ;@ Several bits at once: read,
      ori  r16, 0b11000000 ;@ change: OR sets bits 7 and 6,
      out  PORTB, r16     ;@ write back.
      andi r16, 0b01111111 ;@ AND with a 0 clears: bit 7.
      out  PORTB, r16
      sbis PINC, 2        ;< PINC=4 ;@ Skip the next instruction if bit 2 is set. It is.
      cbi  PORTB, 0       ;@ Therefore this does not run.
      sbis PINC, 2        ;< PINC=0 ;@ Now bit 2 is 0: no skipping.
      cbi  PORTB, 0       ;@ LED 0 off.
end:  rjmp end
