;# A loop that counts down
;% r16 r17 SREG
      ldi  r16, 4         ;@ How many rounds.
      clr  r17            ;@ The sum begins at 0.
again:
      add  r17, r16       ;@ Add the counter: 4 + 3 + 2 + 1.
      dec  r16            ;@ One round less. dec sets Z when 0 is reached.
      brne again          ;@ Not yet zero? Back to the label.
end:  rjmp end
