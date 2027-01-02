;# A delay made of loops
;% r18 r19
;% steps 24
      ldi  r19, 2         ;@ The outer counter.
outer:
      ldi  r18, 3         ;@ The inner counter starts anew each time.
inner:
      dec  r18            ;@ 1 clock cycle.
      brne inner          ;@ 2 cycles when it jumps, 1 when not. So 3 per round.
      dec  r19
      brne outer
end:  rjmp end
