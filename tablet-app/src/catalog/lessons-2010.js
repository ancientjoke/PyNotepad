// The pages of the topics of CSSE2010. See lessons.js for the form.

const t = String.raw, x = (tex) => ({ tex }), fig = (id) => ({ fig: id }), code = (...lines) => ({ code: lines.join("\n") });

export const LESSONS_2010 = [
  { // Numbers and codes
    idea: ["Bits mean nothing by themselves. The code decides what they stand for: the same eight bits can be a number without sign, one with sign, or a letter.", fig("weights8"), "In two's complement the highest bit counts negative. That is all: everything else, also the adding, stays the same.", fig("twos8")],
    steps: ["Decimal to binary: take away the largest power of two that fits, write 1, go on with the rest.", "Binary to hexadecimal: groups of four bits, from the right.", "Negative number: write the positive one, turn all bits around, add 1.", "Reading a signed number: does it begin with 1? Then subtract 2\u207f from the unsigned value.", "Adding: watch the sign. Two positive numbers cannot give a negative one: that is overflow."],
    ask: ["Write \u221277 with 8 bits in two's complement and in hexadecimal. Then add 100."],
    working: [x(t`77 = 64 + 8 + 4 + 1 = 0100\,1101_2`), "Turn the bits around and add 1:", x(t`1011\,0010_2 + 1 = 1011\,0011_2 = \text{0xB3}`), "Check: \u2212128 + 32 + 16 + 2 + 1 = \u221277.", x(t`100 = 0110\,0100_2`), x(t`1011\,0011_2 + 0110\,0100_2 = 1\,0001\,0111_2`), "The ninth bit falls away: 0001 0111 = 23, and \u221277 + 100 = 23. The signs were different, so there cannot be an overflow, although there is a carry."],
    watch: ["Carry and overflow are different things: carry for numbers without sign, overflow for those with sign.", "The range is not even: \u2212128 to 127.", "Making a signed number longer: copy the sign bit, not 0."],
  },
  { // Gates and Boolean algebra
    idea: ["Every digital circuit can be built from AND, OR and NOT, or from NAND alone. A truth table says what it should do; the algebra finds the shortest circuit for it.", x(t`\overline{A \cdot B} = \overline{A} + \overline{B}, \qquad \overline{A + B} = \overline{A} \cdot \overline{B}`), "De Morgan: breaking the line changes the sign. That is how a sum of products becomes a circuit of NAND gates only."],
    steps: ["Write the truth table.", "For each row with output 1, write the product of the inputs (inverted where they are 0).", "Join the products with OR.", "Make it shorter with a Karnaugh map or with the rules.", "For NAND only: invert twice, use De Morgan once."],
    ask: ["A light has two switches. It should be on when exactly one of them is on. Find the formula, and a circuit of NAND gates."],
    working: ["Rows with output 1: A = 0, B = 1 and A = 1, B = 0.", x(t`F = \overline{A}B + A\overline{B} = A \oplus B`), "Nothing can be combined. For NAND gates, invert twice:", x(t`F = \overline{\overline{\overline{A}B + A\overline{B}}} = \overline{\overline{\overline{A}B} \cdot \overline{A\overline{B}}}`), "Three NAND gates and two inverters. With N = NAND(A, B) it needs only four gates:", x(t`F = \overline{\overline{A \cdot N} \cdot \overline{B \cdot N}}, \qquad N = \overline{AB}`)],
    watch: ["NOT(AB) is not NOT A times NOT B.", "AND comes before OR, like times before plus.", "A NAND with three inputs is not two NANDs in a row."], ready: "lnand",
  },
  { // Combinational circuits
    idea: ["The output depends only on the inputs at this moment. Larger blocks are built from small ones: adders from full adders, everything else from multiplexers and decoders.", fig("fa"), "A Karnaugh map puts rows of the truth table beside each other that differ in only one input. Two such ones need that input no more.", fig("kmap4")],
    steps: ["Write the ones into the map. The order of rows and columns is 00, 01, 11, 10.", "Make groups of 1, 2, 4, 8 as large as possible. The edges touch each other.", "Each group keeps the inputs that do not change in it.", "Take as few groups as cover all ones. Don't-cares (X) may be used if they help.", "Join them with OR."],
    ask: ["Find the shortest formula for F(A, B, C), which is 1 for 1, 3, 5, 6 and 7."],
    working: ["The ones are 001, 011, 101, 110, 111.", "In 001, 011, 101 and 111 only C is always 1: a group of four.", x(t`\{001, 011, 101, 111\} \ \Rightarrow\ C`), "110 is left. Together with 111 it is a pair, in which A and B stay 1:", x(t`\{110, 111\} \ \Rightarrow\ AB`), x(t`F = C + AB`), "Check with 110: C = 0, AB = 1, so F = 1. With 100: both 0, so F = 0."],
    watch: ["Writing 00, 01, 10, 11: then neighbours differ in two inputs.", "Groups of 3 or 6 do not exist.", "Too small groups give right but longer formulas."], ready: "lfull",
  },
  { // Latches, flip-flops, registers
    idea: ["Feedback makes a circuit remember. A latch follows its input as long as it is open; a flip-flop looks only at the moment of the clock edge.", fig("dvsl"), "With one clock for all, everything changes at the same time and holds still in between. Several flip-flops side by side are a register."],
    steps: ["Latch or flip-flop? The triangle at the clock marks the edge.", "Timing diagram: mark all active edges first.", "At each edge read D just before it, and draw Q from there to the next edge.", "Check set and reset: some work without the clock.", "Fastest clock: the sum of all delays between two flip-flops."],
    ask: ["Between two flip-flops lies logic with 6 ns. The flip-flops have 2 ns delay and 1 ns setup time. How fast can the clock be?"],
    working: ["After an edge Q needs 2 ns, the logic 6 ns, and the result must be there 1 ns before the next edge:", x(t`T \ge t_{pd} + t_{logic} + t_{setup} = 2 + 6 + 1 = 9\,\mathrm{ns}`), x(t`f \le \frac{1}{9\,\mathrm{ns}} = 111\,\mathrm{MHz}`)],
    watch: ["Changing D shortly after the edge does nothing for a flip-flop.", "S = R = 1 at an SR latch: not allowed.", "Hold time has nothing to do with the clock frequency."], ready: "ldl",
  },
  { // Counters and state machines
    idea: ["A state machine is a register that holds the state, and logic that calculates the next one. A counter is the simplest: each state leads to the next number.", fig("fsm"), "Moore: the output depends only on the state. Mealy: also on the input, so it can react one clock earlier."],
    steps: ["Name the states: what has to be remembered?", "Draw the arrows: each state needs one for every value of the input.", "Give the states numbers in binary.", "Table: state and input at the left, next state and output at the right.", "With D flip-flops, D is the next state. Simplify each column."],
    ask: ["Design a circuit whose output is 1 when the input was 1 at the last two clocks (Moore)."],
    working: ["It has to know how many ones came in a row: none (S0), one (S1), two or more (S2).", "A 0 always leads back to S0. A 1 leads from S0 to S1, from S1 to S2, and stays in S2.", "Codes Q1 Q0: S0 = 00, S1 = 01, S2 = 10. Code 11 is not used.", x(t`D_0 = X\,\overline{Q_1}\,\overline{Q_0}`), "D1 is 1 for X = 1 in S1 and S2. With 11 as don't care:", x(t`D_1 = X\,(Q_1 + Q_0)`), x(t`Z = Q_1`), "Check from S1 with X = 1: D1 = 1, D0 = 0, so S2, and the output is 1."],
    watch: ["Forgetting an arrow: every state needs an answer to every input.", "n states need log\u2082 n flip-flops, rounded up.", "What happens in the unused codes? It should lead back to a used one."], ready: "lcount",
  },
  { // CPU and instructions
    idea: ["The processor repeats three steps: fetch the instruction to which the program counter points, decode it, execute it. The ALU calculates and sets flags, and branches look at those flags.", fig("cycle"), "The AVR has 32 registers with 8 bits. Data memory is reached only with load and store.", fig("avrcpu")],
    steps: ["Give each variable a register, constants only in r16 to r31 (ldi).", "An if is a comparison and a branch that jumps over the block, so with the opposite condition.", "A loop is a label, the body, and a branch back.", "Numbers with 16 bits: low byte first with add, then the high byte with adc.", "Go through it by hand with small numbers, and write down registers and flags."],
    ask: ["Write AVR code that adds the numbers 1 to 10 in r16."],
    working: [code("        clr  r16        ; sum = 0", "        ldi  r17, 10    ; i = 10", "loop:   add  r16, r17   ; sum += i", "        dec  r17        ; i--", "        brne loop       ; until i is 0"), "It counts down, because dec sets the Z flag when it comes to 0, so no comparison is needed.", "r16 goes through 10, 19, 27, 34, 40, 45, 49, 52, 54, 55. The result is 55 = 0x37."],
    watch: ["ldi r5, 1 does not exist: only r16 to r31.", "brge and brlt are for signed numbers, brsh and brlo for those without sign.", "Instructions between the comparison and the branch may change the flags."],
  },
  { // AVR: stack, ports, interrupts, timers
    idea: ["The stack keeps return addresses and saved registers. PUSH stores and then lowers the stack pointer, POP does the opposite, in the opposite order.", fig("stack"), "A port has three registers: DDRx for the direction, PORTx for the output, PINx for reading.", fig("ports"), "An interrupt stops the program at any place, so its routine must leave everything as it was."],
    steps: ["Pin as output: set the bit in DDRx. Pin as input: clear it, and set PORTx for the pull-up.", "Change single bits: |= (1 << n) sets, &= ~(1 << n) clears, ^= (1 << n) toggles.", "Timer: ticks = time \u00b7 clock / prescaler. Choose the prescaler so that it fits into the register.", "CTC mode: compare value = ticks \u2212 1.", "Interrupt: write the routine, enable its source, then enable all with sei()."],
    ask: ["A timer with 16 bits should give an interrupt every 0.5 s. The clock is 8 MHz. Find prescaler and compare value."],
    working: ["Without prescaler it would be 4 million ticks, far more than 65 536.", x(t`\text{prescaler 64}: \quad \frac{8 \cdot 10^6}{64} \cdot 0.5 = 62\,500 \ \text{ticks}`), "That fits. The counter counts from 0, so", x(t`OCR = 62\,500 - 1 = 62\,499`), code("TCCR1A = 0;", "TCCR1B = (1 << WGM12) | (1 << CS11) | (1 << CS10);", "OCR1A = 62499;", "TIMSK1 = (1 << OCIE1A);", "sei();")],
    watch: ["Forgetting the \u22121.", "Reading a button from PORTx instead of PINx.", "Variables that an interrupt changes must be volatile.", "PORTB = (1 << 3) also clears the other seven bits."],
  },
  { // Memory and cache
    idea: ["Fast memory is small and expensive, large memory slow. Programs use the same and neighbouring addresses again and again, so a small cache catches most accesses.", x(t`t = t_{hit} + (1 - h) \cdot t_{penalty}`), "The address tells where to look: the offset chooses the byte in a block, the index the place in the cache, and the tag tells whether it is the right block.", fig("addr")],
    steps: ["Offset bits = log\u2082 (block size).", "Number of sets = size / (block size \u00b7 ways). Index bits = log\u2082 of that.", "Tag = the rest of the address.", "Go through the accesses: index, compare the tag, hit or miss.", "Average time = hit time + miss rate \u00b7 penalty."],
    ask: ["A direct-mapped cache has 8 blocks of 16 bytes. Which of these accesses hit: 0x040, 0x044, 0x0C0, 0x040?"],
    working: [x(t`\text{offset} = \log_2 16 = 4 \ \text{bits}, \qquad \text{index} = \log_2 8 = 3 \ \text{bits}`), "0x040 = 0 100 0000: tag 0, index 4. Empty, so a miss. The block 0x040 to 0x04F comes in.", "0x044: tag 0, index 4, offset 4. A hit.", "0x0C0 = 1 100 0000: tag 1, index 4. Another tag: a miss, it throws the first block out.", "0x040: tag 0, but now tag 1 is there. A miss again.", "One hit in four. With two ways both blocks would fit, and the last access would hit as well."],
    watch: ["Counting tag bits in the size of the cache. It usually means only the data.", "Block number and byte address are different things.", "Fully associative caches have no index."],
  },
  { // Communication
    idea: ["Few wires, so the bits go one after the other. Both sides have to know when a bit begins: by an own clock with an agreed speed (UART), or by a clock line (SPI, I\u00b2C).", fig("uart")],
    steps: ["Time of a bit = 1 / baud rate.", "UART frame: start bit 0, data with the lowest bit first, perhaps parity, stop bit 1.", "Bytes in a second = baud rate / bits in a frame.", "SPI: a select line for each chip, data goes both ways at once.", "I\u00b2C: two wires for all, the address comes first."],
    ask: ["A UART sends with 9600 baud, 8 data bits, no parity, one stop bit. How long does it take to send 1 KB (1024 bytes)?"],
    working: ["Each byte needs a start bit, 8 data bits and a stop bit:", x(t`1 + 8 + 1 = 10 \ \text{bits}`), x(t`t = \frac{1024 \cdot 10}{9600} = 1.07\,\mathrm{s}`), "Only 80 % of the bits are data: 960 bytes in a second."],
    watch: ["Forgetting start and stop bits.", "Reading the diagram from the left as the highest bit: UART sends the lowest first.", "Both sides need the same baud rate, within about 2 %."],
  },
  { // From source to machine code
    idea: ["The processor knows only numbers. The compiler turns C into assembly, the assembler turns each instruction into its number, the linker puts all pieces to their addresses.", fig("build"), "Most AVR instructions have 16 bits: some say what to do, the others which registers or which constant."],
    steps: ["Look up the pattern of the instruction, such as 1110 KKKK dddd KKKK for ldi.", "Write the constant and the number of the register in binary.", "ldi has room for four bits of the register only: r16 is 0000, r31 is 1111.", "Put the bits into the pattern, in groups of four.", "In memory the low byte comes first (little endian)."],
    ask: ["Translate ldi r17, 0x2F and add r16, r17 into machine code."],
    working: ["ldi: K = 0010 1111, and r17 is 17 \u2212 16 = 1, so dddd = 0001:", x(t`1110\ KKKK\ dddd\ KKKK = 1110\ 0010\ 0001\ 1111 = \text{0xE21F}`), "add has the pattern 0000 11rd dddd rrrr. d = 16 = 1 0000, r = 17 = 1 0001. Their highest bits stand apart:", x(t`0000\ 1111\ 0000\ 0001 = \text{0x0F01}`), "In the flash memory the bytes are 1F E2 01 0F."],
    watch: ["Mixing up the order of the bytes when reading a memory dump.", "Labels are not instructions: the assembler replaces them by distances or addresses.", "Directives such as .org tell the assembler something, they make no code."],
  },
];
