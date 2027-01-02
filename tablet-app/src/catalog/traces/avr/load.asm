;# Assembly: move and calculate
;% r16 r17 r5 PORTB
      ldi  r16, 200       ;@ Load a constant. Works only with r16 to r31.
      ldi  r17, 0x0F      ;@ The same number could be written 15 or 0b00001111.
      mov  r5, r16        ;@ Copy: the target stands on the left. r16 keeps its value.
      and  r16, r17       ;@ Bit by bit: only where both have a 1.
      or   r5, r17        ;@ 1 where at least one has a 1.
      eor  r17, r5        ;@ 1 where they are different.
      com  r17            ;@ Turn all bits round.
      inc  r16            ;@ Plus 1.
      swap r16            ;@ Exchange the upper and the lower half.
      ldi  r18, 0xFF      ;@ For an output port one needs a register first: there is no way to write a constant directly.
      out  DDRB, r18      ;@ All pins of port B are outputs.
      out  PORTB, r16     ;@ Put the value on the pins.
end:  rjmp end            ;@ Stay here forever. There is no operating system to go back to.
