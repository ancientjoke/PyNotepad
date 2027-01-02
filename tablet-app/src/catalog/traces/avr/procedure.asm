;# Calling a procedure
;% SP r24 r25 0x08FC:4
      ldi  r24, 20        ;@ The first argument goes into r24 by agreement,
      ldi  r22, 22        ;@ the second one into r22.
      rcall plus          ;@ Put the address of the next instruction on the stack, then jump.
      mov  r25, r24       ;@ The result is in r24.
end:  rjmp end
plus: push r16            ;@ We want to use r16. It may belong to the caller, so save it.
      mov  r16, r22
      add  r24, r16
      pop  r16            ;@ Restore it. What was pushed has to be popped, or ret finds the wrong address.
      ret                 ;@ Take the address from the stack and go on there.
