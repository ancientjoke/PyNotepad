;# Recursion: the sum 3 + 2 + 1
;% SP r24 r25 0x08F4:12
;% steps 40
      ldi  r24, 3
      rcall sum
end:  rjmp end
sum:  tst  r24            ;@ Is it 0? tst only sets the flags.
      breq none           ;@ The simplest case: the sum is 0.
      push r24            ;@ Keep n. Each call puts its own one on the stack.
      dec  r24
      rcall sum           ;@ r24 = sum(n - 1)
      pop  r25            ;@ Our own n is back.
      add  r24, r25       ;@ n + sum(n - 1)
none: ret
