;# if and else with a branch
;% r16 r17 r20 SREG
      ldi  r16, 40
      ldi  r17, 75
      cp   r16, r17       ;@ Calculates r16 - r17 and sets the flags.
      brsh bigger         ;@ Jump if r16 is the same or higher. Here it is not: go on with the next line.
      mov  r20, r17       ;@ The else part.
      rjmp done           ;@ Jump over the other part. Forgotten, both would run.
bigger:
      mov  r20, r16       ;@ The if part.
done: inc  r20            ;@ Here both ways meet again.
end:  rjmp end
