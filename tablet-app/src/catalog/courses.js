// What belongs to which course: figures, ready circuits, formulas and questions, by topic.
// The topics follow the public course profiles of the University of Queensland.
//
// formulas: [name, LaTeX, what the letters mean]; cards: [question, answer, LaTeX of the answer]

import { addFigures } from "../figures.js";
import { CSSE2310 } from "./csse2310.js";
import { DEPTH } from "./depth.js";
import { ILLUSTRATIONS } from "./illustrations.js";

const t = String.raw;
const topic = (n, figs, ready, formulas, cards, tasks = "") => ({ n, figs: figs.split(" ").filter(Boolean), ready: ready.split(" ").filter(Boolean), formulas, cards, tasks: tasks.split(" ").filter(Boolean) });

const LIST = [
  { id: "CSSE2010", n: "Introduction to Computer Systems", topics: [
    topic("Numbers and codes", "weights8 twos8 circle4 signs3 hextab f32 byte endian", "", [
      ["Unsigned value", t`x = \sum_{i=0}^{n-1} b_i\,2^i, \quad 0 \le x \le 2^n - 1`, "n bits, b\u2080 is the lowest bit"],
      ["Two's complement", t`x = -b_{n-1}\,2^{n-1} + \sum_{i=0}^{n-2} b_i\,2^i, \quad -2^{n-1} \le x \le 2^{n-1}-1`, "the highest bit counts negative"],
      ["Change the sign", t`-x = \overline{x} + 1`, "turn all bits around, then add 1"],
      ["Overflow when adding", t`V = c_n \oplus c_{n-1}`, "carry out of the highest bit and carry into it are different"],
      ["Float, 32 bit", t`x = (-1)^S \times 1.F \times 2^{E-127}`, "S sign, E exponent (8 bit), F fraction (23 bit)"],
    ], [
      ["What is the range of an 8-bit number in two's complement?", "\u2212128 to 127."],
      ["How do you negate a number in two's complement?", "Invert every bit and add 1."],
      ["When does adding two signed numbers overflow?", "When both have the same sign and the result has the other one."],
      ["What happens to the sign bit when a signed number is made longer?", "It is copied into all new bits (sign extension)."],
      ["How is the exponent of a 32-bit float stored?", "With 127 added to it (excess 127)."],
      ["Why does one hexadecimal digit stand for four bits?", "Because 16 = 2\u2074."],
    ], "binary twos float adder8"),
    topic("Gates and Boolean algebra", "and2 or2 not nand2 nor2 xor2 xnor2 buffer and3 or3 nand3 nor3 xor3 xnor3 and4 or4 nand4 nor4 nandor norand schmitt lin lout truth2 truth3 truth4 kmap2 kmap3 kmap4", "lnand", [
      ["De Morgan", t`\overline{A \cdot B} = \overline{A} + \overline{B}, \qquad \overline{A + B} = \overline{A} \cdot \overline{B}`, "push the bar down and change the operation"],
      ["Absorption", t`A + A\,B = A, \qquad A + \overline{A}\,B = A + B`, ""],
      ["Distribution", t`A(B + C) = AB + AC, \qquad A + BC = (A+B)(A+C)`, ""],
      ["Exclusive or", t`A \oplus B = A\overline{B} + \overline{A}B`, "1 if exactly one input is 1"],
      ["Combining", t`A\,B + A\,\overline{B} = A`, "this is what a group in a Karnaugh map does"],
    ], [
      ["Which gate gives 0 only if all inputs are 1?", "NAND."],
      ["Which gates can build every other function on their own?", "NAND and NOR."],
      ["How large may a group in a Karnaugh map be?", "1, 2, 4, 8 or 16 cells: a power of two."],
      ["Why are the columns of a Karnaugh map in the order 00, 01, 11, 10?", "Neighbours differ in one bit only (Gray code)."],
      ["What does XOR of many inputs tell?", "Whether the number of ones is odd (parity)."],
      ["Which gate is an OR with both inputs inverted?", "NAND, by De Morgan."],
    ], "kmap gates"),
    topic("Combinational circuits", "ha fa add4 mux2 mux4 mux8 demux4 dec24 dec38 enc42 cmp4 tristate seg7", "lhalf lfull lmux ldec", [
      ["Half adder", t`S = A \oplus B, \qquad C = A \cdot B`, ""],
      ["Full adder", t`S = A \oplus B \oplus C_{in}, \qquad C_{out} = AB + C_{in}(A \oplus B)`, ""],
      ["Multiplexer 2 to 1", t`Y = \overline{S}\,I_0 + S\,I_1`, ""],
      ["Subtract with an adder", t`A - B = A + \overline{B} + 1`, "XOR gates invert B, the carry in adds the 1"],
    ], [
      ["How many select lines does an 8 to 1 multiplexer need?", "3, because 2\u00b3 = 8."],
      ["What does a decoder do?", "It switches on exactly one output: the one with the number at its inputs."],
      ["Why is a ripple-carry adder slow?", "The carry has to run through all stages one after the other."],
      ["What can an output of a tri-state buffer be?", "0, 1, or not connected (high impedance)."],
      ["How can a 4 to 1 multiplexer build any function of two variables?", "The variables go to the select lines, the truth table to the data inputs."],
    ], "gates"),
    topic("Latches, flip-flops, registers", "srlatch dlatch dff dffr dffe jkff tff reg reg4 shift srtab fftab dvsl setup timing clock clk", "lsr ldl lsync", [
      ["D flip-flop", t`Q^{+} = D`, "at the rising edge of the clock"],
      ["JK flip-flop", t`Q^{+} = J\,\overline{Q} + \overline{K}\,Q`, ""],
      ["T flip-flop", t`Q^{+} = T \oplus Q`, ""],
      ["Fastest clock", t`T_{clk} \ge t_{cq} + t_{logic} + t_{setup}`, "from the clock edge through the logic to the next flip-flop"],
    ], [
      ["What is the difference between a latch and a flip-flop?", "A latch follows its input as long as it is enabled, a flip-flop takes it over at one edge of the clock."],
      ["What does an SR latch from NOR gates do with S = R = 0?", "It keeps its value."],
      ["What is the setup time?", "How long D must be stable before the clock edge."],
      ["What is the hold time?", "How long D must stay stable after the clock edge."],
      ["What does a JK flip-flop do with J = K = 1?", "It toggles."],
      ["How do you make a T flip-flop from a D flip-flop?", "D = T \u2295 Q."],
    ]),
    topic("Counters and state machines", "count state state2 trans selfloop fsm moore mealy", "lcount ljohn", [
      ["Flip-flops for n states", t`k = \lceil \log_2 n \rceil`, ""],
      ["Frequency after n stages", t`f_{out} = \frac{f_{clk}}{2^n}`, "each toggling flip-flop halves it"],
    ], [
      ["On what do the outputs of a Moore machine depend?", "Only on the state."],
      ["On what do the outputs of a Mealy machine depend?", "On the state and the inputs."],
      ["How many flip-flops does a machine with 5 states need?", "3."],
      ["What are the steps to design a state machine?", "State diagram, state table, encode the states, next-state and output logic, circuit."],
      ["Why are synchronous counters preferred to ripple counters?", "All flip-flops change at the same moment, so no wrong values appear in between."],
    ]),
    topic("CPU and instructions", "alu avrcpu vonneu harvard cycle pc imem dmem rf control sreg avrregs avradd avrldi avrjmp avrbr adder mux2d signext shl2 immgen aluctl pipeIFID pipeIDEX pipeEXMEM pipeMEMWB pipeline rvr rvi rvs rvb rvu rvj mipsr mipsi mipsj", "", [
      ["Execution time", t`T = N_{instr} \times CPI \times T_{clk}`, "number of instructions, cycles for each, time of a cycle"],
      ["Relative jump", t`PC \leftarrow PC + k + 1`, "k is signed; the program counter counts words of 16 bits"],
      ["Signed less than", t`S = N \oplus V`, "for BRLT and BRGE after a comparison"],
    ], [
      ["What does the program counter hold?", "The address of the next instruction."],
      ["Which registers of the AVR can LDI use?", "r16 to r31: only 4 bits are left for the register."],
      ["What is special about a Harvard architecture?", "Program and data have separate memories and buses."],
      ["When is the Z flag set?", "When the result is zero."],
      ["When is the C flag set by an addition?", "When there is a carry out of bit 7: the unsigned result does not fit."],
      ["Which register pairs are the pointers X, Y and Z?", "r27:r26, r29:r28 and r31:r30."],
      ["What are the steps of an instruction?", "Fetch, decode, execute."],
    ]),
    topic("AVR: stack, ports, interrupts, timers", "stack ports intr pwm avrmem mem", "", [
      ["Timer in CTC mode", t`OCR = \frac{f_{clk}}{N \cdot f} - 1`, "N prescaler, f how often it should happen"],
      ["Fast PWM, frequency", t`f_{PWM} = \frac{f_{clk}}{N\,(TOP + 1)}`, ""],
      ["Duty cycle", t`D = \frac{OCR + 1}{TOP + 1}`, "non-inverting mode"],
      ["ADC, 10 bit", t`ADC = \frac{V_{in} \cdot 1024}{V_{ref}}`, ""],
    ], [
      ["What does PUSH do with the stack pointer of an AVR?", "It stores the byte at SP and then lowers SP by one."],
      ["What does RCALL put on the stack?", "The return address."],
      ["Which register makes a pin an output?", "DDRx: a 1 means output."],
      ["What does writing 1 to PORTx do if the pin is an input?", "It switches the pull-up resistor on."],
      ["What must an interrupt service routine save?", "SREG and every register that it changes."],
      ["What is the difference between RET and RETI?", "RETI also allows interrupts again (I = 1)."],
      ["Why are variables shared with an interrupt routine volatile in C?", "So that the compiler reads them from memory each time."],
    ], "timer"),
    topic("Memory and cache", "pyramid cache cache2 addr memread disk bus buswidth tristatebus", "", [
      ["Bits of a cache address", t`\text{offset} = \log_2 B, \quad \text{index} = \log_2 S, \quad \text{tag} = \text{rest}`, "B bytes in a block, S sets"],
      ["Average access time", t`t = t_{hit} + r_{miss} \times t_{penalty}`, ""],
      ["Size of a memory", t`\text{bits} = 2^{a} \times d`, "a address lines, d data lines"],
      ["Disk access", t`t = t_{seek} + \tfrac{1}{2}\,t_{rotation} + t_{transfer}`, ""],
    ], [
      ["Which two kinds of locality make caches work?", "Temporal: used again soon. Spatial: neighbours are used soon."],
      ["In a direct-mapped cache, where can a block be?", "In exactly one line, given by the index."],
      ["What is the tag for?", "To check which of the possible blocks is in the line."],
      ["What does the valid bit tell?", "Whether the line holds real data at all."],
      ["Why must only one tri-state driver of a bus be on?", "Otherwise two outputs work against each other."],
    ], "cache"),
    topic("Communication", "uart spi i2c", "", [
      ["UART baud rate register", t`UBRR = \frac{f_{clk}}{16 \cdot \text{baud}} - 1`, "normal speed"],
      ["Bits per character", t`\text{rate} = \frac{\text{baud}}{1 + d + p + s}`, "start bit, d data, p parity, s stop bits"],
    ], [
      ["How does a receiver notice the start of a UART frame?", "The line falls from its idle level 1 to 0 (start bit)."],
      ["Which bit does a UART send first?", "The lowest one."],
      ["Which lines does SPI use?", "SCK, MOSI, MISO and one select line for each device."],
      ["How does I\u00b2C choose a device with only two lines?", "Each device has an address, which is sent first."],
      ["What does even parity mean?", "The parity bit makes the number of ones even."],
    ], "uart"),
    topic("From source to machine code", "build", "", [], [
      ["What does the first pass of an assembler do?", "It collects the addresses of all labels in the symbol table."],
      ["What does the second pass do?", "It translates the instructions with the addresses from the table."],
      ["What does the linker do?", "It joins object files, relocates addresses and fills in external references."],
      ["What is an external reference?", "A name that is used in a file but defined in another one."],
    ]),
  ] },

  { id: "ELEC2300", n: "Electromagnetism and Electromechanics", topics: [
    topic("Electric field and potential", "coulomb qplus qminus dipole twoplus gausssph gausscyl", "", [
      ["Coulomb's law", t`F = \frac{1}{4\pi\varepsilon_0}\,\frac{|q_1 q_2|}{r^2}`, "\u03b5\u2080 = 8.854 \u00b7 10\u207b\u00b9\u00b2 F/m"],
      ["Field of a point charge", t`E = \frac{q}{4\pi\varepsilon_0 r^2}, \qquad \vec{F} = q\,\vec{E}`, ""],
      ["Gauss's law", t`\oint \vec{E} \cdot d\vec{A} = \frac{Q_{enc}}{\varepsilon_0}`, "Q inside of the closed surface"],
      ["Potential", t`V = \frac{q}{4\pi\varepsilon_0 r}, \qquad V_{ab} = -\int_b^a \vec{E} \cdot d\vec{l}`, ""],
      ["Long charged wire", t`E = \frac{\lambda}{2\pi\varepsilon_0 r}`, "\u03bb charge per metre"],
    ], [
      ["In which direction do electric field lines go?", "From positive to negative charges."],
      ["How large is the field inside a conductor at rest?", "Zero; the charge sits on the surface."],
      ["How does the field of a point charge fall with distance?", "With 1/r\u00b2."],
      ["And the field of a long wire?", "With 1/r."],
      ["Which angle do field lines and equipotentials make?", "90\u00b0."],
    ], "coulomb fields2 potential2"),
    topic("Capacitance and dielectrics", "plates dielec cap cappol stepRC", "", [
      ["Capacitance", t`C = \frac{Q}{V} = \frac{\varepsilon_r \varepsilon_0 A}{d}`, "A area, d distance of the plates"],
      ["Energy", t`W = \tfrac{1}{2} C V^2`, ""],
      ["Current", t`i = C\,\frac{dv}{dt}`, ""],
      ["In series and in parallel", t`\frac{1}{C_s} = \frac{1}{C_1} + \frac{1}{C_2}, \qquad C_p = C_1 + C_2`, ""],
    ], [
      ["What does a dielectric do to the capacitance?", "It multiplies it by \u03b5\u1d63."],
      ["Why does the field get weaker in a dielectric?", "Its molecules turn and make a field in the other direction."],
      ["What cannot jump at a capacitor?", "The voltage."],
      ["How do capacitors in series add?", "Like resistors in parallel."],
    ], "capacitor capnet"),
    topic("Magnetic forces", "fwire circmotion rhr loopdip bin bout", "", [
      ["Force on a charge", t`\vec{F} = q\,(\vec{E} + \vec{v} \times \vec{B})`, ""],
      ["Force on a wire", t`F = B\,I\,L \sin\theta`, "\u03b8 between wire and field"],
      ["Circle in a field", t`r = \frac{m v}{|q| B}`, "v at right angles to B"],
      ["Torque on a loop", t`T = N I A B \sin\theta`, "N turns with the area A"],
    ], [
      ["Can a magnetic field change the speed of a charge?", "No, its force is always at right angles to the movement."],
      ["When is there no force on a wire in a field?", "When it runs along the field."],
      ["What does a cross in a circle mean?", "Into the page. A dot means out of it."],
      ["In which direction is the force on an electron?", "Opposite to that on a positive charge."],
    ], "wireforce orbit loopT"),
    topic("Sources of magnetic fields", "bwire solenoid toroid barmag loopdip", "", [
      ["Ampere's law", t`\oint \vec{B} \cdot d\vec{l} = \mu_0 I_{enc}`, "\u03bc\u2080 = 4\u03c0 \u00b7 10\u207b\u2077 H/m"],
      ["Long wire", t`B = \frac{\mu_0 I}{2\pi r}`, ""],
      ["Long solenoid", t`B = \mu_0 n I`, "n turns per metre"],
      ["Toroid", t`B = \frac{\mu_0 N I}{2\pi r}`, ""],
    ], [
      ["How do you find the direction of the field around a wire?", "Right hand: the thumb along the current, the fingers show the field."],
      ["Do magnetic field lines have a start?", "No, they are always closed."],
      ["Two parallel wires with currents in the same direction: what do they do?", "They attract each other."],
      ["What does iron in a coil do?", "It makes B much larger, by the factor \u03bc\u1d63, until it saturates."],
    ], "wirefield parwires solen"),
    topic("Electromagnetic induction", "fluxloop rail lenz acgen eddy", "", [
      ["Flux", t`\Phi = \int \vec{B} \cdot d\vec{A} = B A \cos\theta`, "in weber"],
      ["Faraday's law", t`e = -N\,\frac{d\Phi}{dt}`, ""],
      ["Moving rod", t`e = B L v`, "all at right angles"],
      ["Turning coil", t`e(t) = N B A \omega \sin \omega t`, ""],
    ], [
      ["What does Lenz's law say?", "The induced current works against the change that causes it."],
      ["Why are cores made of thin sheets?", "To keep eddy currents, and their losses, small."],
      ["Name three ways to change the flux through a coil.", "Change B, change the area, turn the coil."],
      ["How does the voltage of a generator change if it turns twice as fast?", "It doubles, and so does the frequency."],
    ], "rod coilemf acgenv"),
    topic("Inductance and magnetic circuits", "ind indcore core coregap hyst resiec mmf", "mageq", [
      ["Inductance", t`L = \frac{N\Phi}{I} = \frac{N^2}{\mathcal{R}}, \qquad v = L\,\frac{di}{dt}`, ""],
      ["Reluctance", t`\mathcal{R} = \frac{l}{\mu_r \mu_0 A}`, "l length of the path, A its cross-section"],
      ["Hopkinson's law", t`N I = \Phi\,\mathcal{R}_{total}`, "like V = I R"],
      ["Energy", t`W = \tfrac{1}{2} L I^2`, ""],
      ["B and H", t`B = \mu_r \mu_0 H, \qquad \oint H\,dl = N I`, ""],
    ], [
      ["What corresponds to voltage in a magnetic circuit?", "The magnetomotive force N\u00b7I."],
      ["Why does a small air gap matter so much?", "Its reluctance is large, because \u03bc\u1d63 of air is 1."],
      ["What cannot jump at an inductor?", "The current."],
      ["What is the area of the hysteresis loop?", "The energy that is lost in each cycle, per volume."],
      ["How does L change with twice the turns?", "It becomes four times as large."],
    ], "gap solen"),
    topic("Electric circuits", "res vdc idc sw amm volt lamp battery thev norton twoport", "divider twomesh thevenin bridgew", [
      ["Kirchhoff's laws", t`\sum I = 0 \ \text{(node)}, \qquad \sum V = 0 \ \text{(loop)}`, ""],
      ["Voltage divider", t`V_2 = V\,\frac{R_2}{R_1 + R_2}`, ""],
      ["Parallel resistors", t`R = \frac{R_1 R_2}{R_1 + R_2}`, ""],
      ["Th\u00e9venin and Norton", t`V_{th} = I_N R_{th}, \qquad R_{th} = \frac{V_{oc}}{I_{sc}}`, "open-circuit voltage, short-circuit current"],
      ["Power", t`P = V I = I^2 R = \frac{V^2}{R}`, ""],
    ], [
      ["How do you find the Th\u00e9venin resistance?", "Replace voltage sources by wires and current sources by gaps, then look into the terminals."],
      ["When does a load get the most power?", "When its resistance equals the Th\u00e9venin resistance."],
      ["What does superposition mean?", "In a linear circuit the effects of the sources can be calculated one by one and added."],
    ], "divider node thev"),
    topic("AC circuits and phasors", "sinerms phr phl phc phrlc ztri plane impz rescurve vac", "rlcser rclow crhigh", [
      ["Impedances", t`Z_R = R, \qquad Z_L = j\omega L, \qquad Z_C = \frac{1}{j\omega C}`, "\u03c9 = 2\u03c0f"],
      ["Effective value", t`V_{rms} = \frac{V_m}{\sqrt{2}}`, "for a sine"],
      ["Series RLC", t`Z = R + j\left(\omega L - \frac{1}{\omega C}\right), \quad |Z| = \sqrt{R^2 + X^2}`, ""],
      ["Resonance", t`\omega_0 = \frac{1}{\sqrt{LC}}, \qquad Q = \frac{\omega_0 L}{R}`, "Q for the series circuit"],
      ["Phase angle", t`\varphi = \arctan\frac{X}{R}`, "positive: the voltage leads"],
    ], [
      ["At an inductor, what leads: voltage or current?", "The voltage, by 90\u00b0."],
      ["At a capacitor?", "The current, by 90\u00b0."],
      ["What is the impedance of a series circuit at resonance?", "Only R: both reactances cancel."],
      ["What does 230 V of the mains mean?", "The effective value; the peak is 325 V."],
    ], "impedance reson"),
    topic("Power in AC circuits", "ptri pfc wattm", "pfcor", [
      ["Real power", t`P = V I \cos\varphi`, "effective values, in watt"],
      ["Reactive and apparent power", t`Q = V I \sin\varphi, \qquad S = V I = \sqrt{P^2 + Q^2}`, "in var and VA"],
      ["Complex power", t`\mathbf{S} = \mathbf{V}\,\mathbf{I}^{*} = P + jQ`, ""],
      ["Capacitor for correction", t`C = \frac{P\,(\tan\varphi_1 - \tan\varphi_2)}{\omega V^2}`, "in parallel with the load"],
      ["Most power", t`Z_L = Z_{th}^{*}, \qquad P_{max} = \frac{|V_{th}|^2}{4 R_{th}}`, "V effective"],
    ], [
      ["What does a power factor of 1 mean?", "Current and voltage are in phase: no reactive power."],
      ["Why is a low power factor bad?", "More current for the same power, so more losses in the lines."],
      ["What does lagging mean?", "The current is behind the voltage: an inductive load."],
      ["Does correcting the power factor change the real power of the load?", "No, only the current that the source delivers."],
    ], "powerfactor cpower"),
    topic("Three phases", "threephase phthree wye delta", "", [
      ["Star", t`V_L = \sqrt{3}\,V_{ph}, \qquad I_L = I_{ph}`, "line and phase values"],
      ["Delta", t`V_L = V_{ph}, \qquad I_L = \sqrt{3}\,I_{ph}`, ""],
      ["Power", t`P = \sqrt{3}\,V_L I_L \cos\varphi`, "balanced load"],
      ["Star and delta", t`Z_\Delta = 3\,Z_Y`, "balanced load"],
    ], [
      ["How far apart are the three phases?", "120\u00b0."],
      ["How large is the current in the neutral wire of a balanced star?", "Zero."],
      ["What is the line voltage of a 230 V star system?", "400 V."],
    ], "threephase"),
    topic("Transformers", "trafo trafoid trafoct trafocore", "trafolo trafoeq", [
      ["Ideal transformer", t`\frac{V_1}{V_2} = \frac{N_1}{N_2} = a, \qquad \frac{I_1}{I_2} = \frac{1}{a}`, ""],
      ["Referred impedance", t`Z' = a^2 Z`, "secondary side seen from the primary"],
      ["Voltage induced", t`E = 4.44\,f\,N\,\Phi_{max}`, "effective value"],
      ["Voltage regulation", t`VR = \frac{V_{2,\,no\ load} - V_{2,\,full}}{V_{2,\,full}} \times 100\,\%`, ""],
      ["Efficiency", t`\eta = \frac{P_{out}}{P_{out} + P_{Cu} + P_{core}}`, ""],
    ], [
      ["Which losses does the open-circuit test give?", "Those of the core."],
      ["Which does the short-circuit test give?", "Those of the copper, and the series impedance."],
      ["When is a transformer most efficient?", "When copper and core losses are equal."],
      ["Why does a transformer not work with DC?", "The flux does not change, so nothing is induced."],
    ], "transformer trtest treff"),
    topic("Rotating machines", "dcmotor commut dctorque syncm indtorque motor", "dcmeq", [
      ["DC machine", t`E_a = k\Phi\omega, \qquad T = k\Phi I_a`, ""],
      ["DC motor", t`V = E_a + I_a R_a, \qquad \omega = \frac{V - I_a R_a}{k\Phi}`, ""],
      ["Synchronous speed", t`n_s = \frac{120 f}{p}`, "in rpm, p number of poles"],
      ["Slip", t`s = \frac{n_s - n}{n_s}`, ""],
      ["Mechanical power", t`P = T \omega`, "\u03c9 in rad/s"],
    ], [
      ["What does the commutator of a DC machine do?", "It turns the current in the coils around, so the torque keeps its direction."],
      ["Why does a DC motor draw a large current when it starts?", "It stands still, so there is no back EMF."],
      ["What is the slip of an induction motor at standstill?", "1."],
      ["Why can an induction motor not reach the synchronous speed?", "Without slip nothing would be induced in the rotor, so there would be no torque."],
      ["How fast does a 4-pole machine turn at 50 Hz (synchronous)?", "1500 rpm."],
    ], "dcmotor dcspeed slip"),
  ] },

  { id: "ELEC2400", n: "Electronic Devices and Circuits", topics: [
    topic("Circuit analysis", "res vdc idc vcvs cccs gnd thev norton twoport", "divider twomesh thevenin bridgew", [
      ["Nodal analysis", t`\sum_k \frac{V_n - V_k}{R_k} = I_{in}`, "for each node except the reference"],
      ["Th\u00e9venin", t`V_{th} = V_{oc}, \qquad R_{th} = \frac{V_{oc}}{I_{sc}}`, ""],
      ["Charging a capacitor", t`v(t) = V_\infty + (V_0 - V_\infty)\,e^{-t/\tau}, \qquad \tau = RC`, ""],
    ], [
      ["What is a supernode?", "Two nodes with a voltage source between them, treated as one for Kirchhoff's current law."],
      ["How do you find R\u209c\u2095 if there are dependent sources?", "Apply a test source, or use open voltage divided by short-circuit current."],
      ["After how many time constants is a capacitor practically charged?", "5."],
    ], "node thev divider rcstep"),
    topic("Diodes", "diode zener schottky led photo bridge diodem iv ivdiode loadline pnjunc halfwave fullwave", "dhalf dfull zenerreg clipper", [
      ["Diode equation", t`i = I_S\left(e^{v/(n V_T)} - 1\right), \qquad V_T = \frac{kT}{q} \approx 25\,\mathrm{mV}`, "at room temperature"],
      ["Small-signal resistance", t`r_d = \frac{n V_T}{I_D}`, ""],
      ["Load line", t`i = \frac{V_s - v}{R}`, ""],
      ["Ripple, half wave", t`V_r \approx \frac{I_L}{f\,C}`, "full wave: 2f instead of f"],
      ["Peak inverse voltage", t`PIV = V_m \ \text{(bridge)}, \quad 2V_m \ \text{(half wave with C)}`, ""],
    ], [
      ["How do you analyse a circuit with ideal diodes?", "Assume which conduct, calculate, and check the assumption."],
      ["What is in the depletion region?", "Fixed ions, but no free charges."],
      ["Which way round is a Zener diode used?", "In reverse, in its breakdown."],
      ["How many diodes conduct at a time in a bridge rectifier?", "Two."],
      ["How does the diode voltage change for ten times the current?", "By about 60 mV (n = 1)."],
    ], "diode ripple zenreg"),
    topic("Bipolar transistors", "npn pnp npnstruct bjtout hybridpi tmodel", "ce cc", [
      ["Currents", t`I_C = \beta I_B, \qquad I_E = I_B + I_C, \qquad \alpha = \frac{\beta}{\beta + 1}`, "active region"],
      ["Collector current", t`I_C = I_S\,e^{V_{BE}/V_T}`, ""],
      ["Small-signal parameters", t`g_m = \frac{I_C}{V_T}, \qquad r_\pi = \frac{\beta}{g_m}, \qquad r_o = \frac{V_A}{I_C}`, ""],
      ["Four-resistor bias", t`I_B = \frac{V_{BB} - V_{BE}}{R_{B} + (\beta + 1) R_E}`, "V_BB and R_B are the Th\u00e9venin equivalent of the divider"],
      ["Common emitter gain", t`A_v = -g_m\,(R_C \parallel R_L \parallel r_o)`, "emitter at signal ground"],
      ["Emitter follower", t`A_v = \frac{(\beta+1)R_E}{r_\pi + (\beta+1)R_E} \approx 1`, ""],
    ], [
      ["In the active region, how are the junctions of an NPN biased?", "Base-emitter forward, base-collector reverse."],
      ["How do you notice saturation?", "V_CE is only about 0.2 V, and I_C is smaller than \u03b2\u00b7I_B."],
      ["Why is there a resistor at the emitter?", "It keeps the operating point steady when \u03b2 or the temperature changes."],
      ["Which amplifier turns the signal around: CE, CC or CB?", "Common emitter."],
      ["What happens to DC sources in the small-signal circuit?", "Voltage sources become shorts, current sources open."],
      ["What is an emitter follower good for?", "High input and low output resistance: a buffer."],
    ], "bias cegain follower"),
    topic("Multistage amplifiers", "stage crossover vamp", "opamp3", [
      ["Gain of a chain", t`A = A_1\,\frac{R_{i2}}{R_{o1} + R_{i2}}\,A_2`, "with the loading between the stages"],
      ["In decibels", t`A_{dB} = 20 \log_{10}|A_v|, \qquad A_{dB,\,total} = \sum A_{dB}`, ""],
      ["Class B, best efficiency", t`\eta_{max} = \frac{\pi}{4} \approx 78.5\,\%`, ""],
    ], [
      ["Why is the gain of two stages smaller than the product of their open gains?", "The second stage loads the first one."],
      ["What causes crossover distortion?", "In class B neither transistor conducts while the input is within about \u00b10.7 V."],
      ["How is it avoided?", "Class AB: a small current always flows, set by two diodes for example."],
      ["What must the output stage of an amplifier be good at?", "Low output resistance and large currents."],
    ], "chain"),
    topic("Amplifier models", "vamp iamp gmamp twoport sumj", "", [
      ["Voltage amplifier with source and load", t`\frac{V_o}{V_s} = \frac{R_i}{R_s + R_i}\,A_{vo}\,\frac{R_L}{R_o + R_L}`, ""],
      ["Conversion", t`A_{vo} = \frac{A_{is} R_o}{R_i} = G_m R_o`, "between the models"],
      ["Power gain", t`G = \frac{P_o}{P_i} = A_v^2\,\frac{R_i}{R_L}`, ""],
    ], [
      ["Ideal voltage amplifier: what are R\u1d62 and R\u2092?", "Infinite and zero."],
      ["Ideal current amplifier?", "R\u1d62 zero and R\u2092 infinite."],
      ["How do you measure R\u2092?", "Open-circuit voltage divided by short-circuit current."],
    ], "ampmodel chain"),
    topic("Current sources", "idc npn", "mirror", [
      ["Current mirror", t`I_O = \frac{I_{REF}}{1 + 2/\beta}, \qquad I_{REF} = \frac{V_{CC} - V_{BE}}{R}`, "equal transistors"],
      ["Output resistance", t`R_o = r_o = \frac{V_A}{I_O}`, "simple mirror"],
      ["Widlar source", t`I_O R_E = V_T \ln\frac{I_{REF}}{I_O}`, ""],
    ], [
      ["Why do both transistors of a mirror carry the same current?", "They have the same V_BE."],
      ["What does a Wilson mirror do better?", "Less error from the base currents, and a much higher output resistance."],
      ["Why are current sources used instead of large resistors in integrated circuits?", "They need less area and voltage, and have a high signal resistance."],
    ], "mirrorR widlar"),
    topic("Differential amplifiers", "", "diffpair", [
      ["Differential and common mode", t`v_{id} = v_1 - v_2, \qquad v_{ic} = \tfrac{1}{2}(v_1 + v_2)`, ""],
      ["Differential gain", t`A_d = \frac{g_m R_C}{2}`, "output at one collector"],
      ["Common-mode gain", t`A_{cm} \approx -\frac{R_C}{2 R_{EE}}`, "R_EE resistance of the current source"],
      ["Rejection", t`CMRR = \left|\frac{A_d}{A_{cm}}\right| = g_m R_{EE}`, "one-sided output"],
    ], [
      ["What does a differential amplifier suppress?", "What both inputs have in common, such as hum."],
      ["How can the common-mode rejection be improved?", "With a current source of high resistance at the emitters."],
      ["How far can the input difference go before one side takes all the current?", "About 4V_T, 100 mV."],
    ], "diffg"),
    topic("Field-effect transistors", "nmos pmos nmosl pmosl njf pjf mosstruct mosout mostrans mosss", "cs cmosinv", [
      ["Saturation", t`I_D = \tfrac{1}{2}\,k\,(V_{GS} - V_t)^2, \qquad V_{DS} \ge V_{GS} - V_t`, "k = \u03bc\u2099C\u2092\u2093\u00b7W/L"],
      ["Triode region", t`I_D = k\left[(V_{GS} - V_t)V_{DS} - \tfrac{1}{2}V_{DS}^2\right]`, ""],
      ["Transconductance", t`g_m = k\,(V_{GS} - V_t) = \sqrt{2 k I_D}`, ""],
      ["Common source gain", t`A_v = -g_m\,(R_D \parallel r_o)`, ""],
      ["Source follower", t`A_v = \frac{g_m R_S}{1 + g_m R_S}`, ""],
    ], [
      ["How much DC current flows into the gate of a MOSFET?", "None: it is insulated."],
      ["In which region does a MOSFET amplify?", "Saturation."],
      ["When is an NMOS cut off?", "When V_GS is below V\u209c."],
      ["How does an NMOS behave for small V_DS?", "Like a resistor that V_GS controls."],
      ["Which transistor of a CMOS inverter conducts with 0 V at the input?", "The PMOS."],
    ], "mosbias mosregion csgain"),
    topic("Operational amplifiers", "opamp opamp5", "opinv opnon opbuf opsum opdiff opint", [
      ["Ideal rules", t`v_+ = v_-, \qquad i_+ = i_- = 0`, "with negative feedback"],
      ["Inverting", t`A = -\frac{R_2}{R_1}`, ""],
      ["Non-inverting", t`A = 1 + \frac{R_2}{R_1}`, ""],
      ["Difference amplifier", t`v_o = \frac{R_2}{R_1}(v_2 - v_1)`, "with equal ratios"],
      ["Integrator", t`v_o = -\frac{1}{RC}\int v_i\,dt`, ""],
      ["Instrumentation amplifier", t`A = \left(1 + \frac{2R}{R_G}\right)\frac{R_4}{R_3}`, ""],
      ["Slew rate", t`f_{max} = \frac{SR}{2\pi V_m}`, "full-power bandwidth"],
    ], [
      ["When do the ideal rules hold?", "With negative feedback, and as long as the output does not reach the supplies."],
      ["What is a virtual ground?", "A node that is held at 0 V without being connected to ground."],
      ["What does a voltage follower do?", "Gain 1, but it delivers the current itself."],
      ["What happens to an op-amp without feedback?", "The output goes to one of the supplies: a comparator."],
    ], "opamp opsummer slew"),
    topic("Frequency response", "bode lowpass highpass bandpass gbw stepRC", "rclow crhigh opint", [
      ["Cut-off frequency", t`f_c = \frac{1}{2\pi R C}`, "R as seen by the capacitor"],
      ["Low-pass", t`H(j\omega) = \frac{1}{1 + j\,\omega/\omega_c}`, ""],
      ["High-pass", t`H(j\omega) = \frac{j\,\omega/\omega_c}{1 + j\,\omega/\omega_c}`, ""],
      ["Gain and bandwidth", t`A_{CL}\cdot f_{CL} = f_t`, "op-amp with one pole"],
      ["Miller effect", t`C_{in} = C\,(1 + |A_v|)`, "capacitor from output to input of an inverting stage"],
    ], [
      ["How much is \u22123 dB?", "0.707 of the voltage, half of the power."],
      ["How steep is a filter with one pole?", "20 dB for each decade."],
      ["Which capacitors limit the low frequencies of an amplifier?", "The coupling and bypass capacitors."],
      ["And the high ones?", "Those inside of the transistors, made larger by the Miller effect."],
      ["What is the phase of a low-pass at its cut-off?", "\u221245\u00b0."],
    ], "filter corner miller rcstep"),
  ] },

  { id: "MATH1052", n: "Multivariate Calculus and ODEs", topics: [
    topic("First-order ODEs", "slope phaseline euler tank time", "", [
      ["Separable", t`\frac{dy}{dx} = f(x)\,g(y) \ \Rightarrow\ \int \frac{dy}{g(y)} = \int f(x)\,dx`, "also check g(y) = 0"],
      ["Linear", t`y' + p(x)\,y = q(x), \qquad \mu = e^{\int p\,dx}, \qquad y = \frac{1}{\mu}\int \mu\,q\,dx`, "\u03bc integrating factor"],
      ["Euler's method", t`y_{n+1} = y_n + h\,f(x_n, y_n), \qquad x_{n+1} = x_n + h`, "h step"],
      ["Logistic growth", t`\frac{dP}{dt} = rP\left(1 - \frac{P}{K}\right), \qquad P(t) = \frac{K}{1 + A e^{-rt}}`, "K capacity"],
      ["Cooling", t`T(t) = T_s + (T_0 - T_s)\,e^{-kt}`, "T\u209b surroundings"],
    ], [
      ["What is an equilibrium solution?", "A constant solution: f(y) = 0."],
      ["When is an equilibrium stable?", "When nearby solutions move towards it: f\u2032(y*) < 0."],
      ["What is the first step for a linear first-order ODE?", "Bring it to the form y\u2032 + p(x) y = q(x)."],
      ["How does the error of Euler's method change with half the step?", "It is about halved."],
      ["What may get lost when you separate the variables?", "Constant solutions, because you divide by g(y)."],
    ], "separable linear euler stability cooling"),
    topic("Second-order ODEs", "damping springmass", "", [
      ["Characteristic equation", t`a y'' + b y' + c y = 0 \ \Rightarrow\ a\lambda^2 + b\lambda + c = 0`, ""],
      ["Two real roots", t`y = C_1 e^{\lambda_1 x} + C_2 e^{\lambda_2 x}`, ""],
      ["Repeated root", t`y = (C_1 + C_2 x)\,e^{\lambda x}`, ""],
      ["Complex roots", t`\lambda = \alpha \pm i\beta: \quad y = e^{\alpha x}(C_1 \cos\beta x + C_2 \sin\beta x)`, ""],
      ["Inhomogeneous", t`y = y_h + y_p`, "general solution of the homogeneous equation plus one particular solution"],
      ["Spring with damper", t`m\ddot{x} + c\dot{x} + kx = F(t), \qquad c^2 - 4mk \ \text{decides}`, ""],
    ], [
      ["What does c\u00b2 < 4mk mean for a spring?", "Underdamped: it swings with falling amplitude."],
      ["Your guess for y\u209a is already in y\u2095. What do you do?", "Multiply it by x."],
      ["Which guess fits a right side of 3 cos 2x?", "A cos 2x + B sin 2x."],
      ["How many conditions fix a solution of a second-order ODE?", "Two."],
    ], "secondorder ivp2 particular damped"),
    topic("Functions, conics, surfaces", "circleeq ellipseeq parabolaeq hyperbolaeq axes3 planes parab parabdown saddle cone sphere ellipsoid cylin hyper1 hyper2 section cbowl celli csaddle cplane", "", [
      ["Ellipse", t`\frac{(x-h)^2}{a^2} + \frac{(y-k)^2}{b^2} = 1, \qquad c^2 = a^2 - b^2`, "foci at distance c from the centre, a > b"],
      ["Hyperbola", t`\frac{(x-h)^2}{a^2} - \frac{(y-k)^2}{b^2} = 1, \qquad y - k = \pm\frac{b}{a}(x - h)`, "with its asymptotes"],
      ["Complete the square", t`x^2 + bx = \left(x + \tfrac{b}{2}\right)^2 - \tfrac{b^2}{4}`, ""],
      ["Plane", t`a(x - x_0) + b(y - y_0) + c(z - z_0) = 0, \qquad \vec{n} = \langle a, b, c\rangle`, ""],
      ["Contour", t`\{(x, y) : f(x, y) = C\}`, "all points where f has the value C"],
    ], [
      ["What are the contours of z = x\u00b2 + y\u00b2?", "Circles around the origin, closer together further out."],
      ["What are the contours of a plane?", "Parallel lines at equal distances."],
      ["What does it mean if contours are close together?", "The surface is steep there."],
      ["Which surface is z = x\u00b2 \u2212 y\u00b2?", "A saddle (hyperbolic paraboloid)."],
      ["Which cross-sections does z = x\u00b2 + y\u00b2 have for fixed x?", "Parabolas."],
    ], "conic planept"),
    topic("Limits and continuity", "polar", "", [
      ["Limit", t`\lim_{(x,y)\to(a,b)} f(x,y) = L`, "the same L along every path"],
      ["Polar coordinates", t`x = r\cos\theta, \quad y = r\sin\theta, \quad r \to 0`, "for limits at the origin"],
      ["Squeeze", t`|f(x,y) - L| \le g(x,y) \to 0 \ \Rightarrow\ f(x,y) \to L`, ""],
    ], [
      ["How do you show that a limit does not exist?", "Find two paths with different values."],
      ["Do equal values along all straight lines prove that a limit exists?", "No, a curve such as y = x\u00b2 can still give another value."],
      ["When is f continuous at (a, b)?", "When the limit there equals f(a, b)."],
    ], "limit"),
    topic("Partial derivatives, tangent planes", "tangent section", "", [
      ["Partial derivative", t`f_x(a,b) = \lim_{h \to 0} \frac{f(a+h, b) - f(a,b)}{h}`, "y is held constant"],
      ["Tangent plane", t`z = f(a,b) + f_x(a,b)(x-a) + f_y(a,b)(y-b)`, ""],
      ["Differential", t`df = f_x\,dx + f_y\,dy`, "for small changes and errors"],
      ["Mixed derivatives", t`f_{xy} = f_{yx}`, "if they are continuous"],
      ["Chain rule", t`\frac{dz}{dt} = \frac{\partial z}{\partial x}\frac{dx}{dt} + \frac{\partial z}{\partial y}\frac{dy}{dt}`, ""],
    ], [
      ["What does f\u2093(a, b) mean on the surface?", "The slope in the direction of x at that point."],
      ["What is the linear approximation good for?", "Values of f near (a, b)."],
      ["A normal vector of the graph z = f(x, y)?", "\u27e8f\u2093, f\u1d67, \u22121\u27e9."],
    ], "tangent linapprox chainr"),
    topic("Gradient, directional derivatives", "gradlevel dirder cbowl", "", [
      ["Gradient", t`\nabla f = \left\langle \frac{\partial f}{\partial x}, \frac{\partial f}{\partial y} \right\rangle`, ""],
      ["Directional derivative", t`D_{\hat{u}} f = \nabla f \cdot \hat{u} = |\nabla f| \cos\theta`, "\u00fb must have length 1"],
      ["Steepest ascent", t`\max D_{\hat{u}} f = |\nabla f| \quad \text{along} \quad \nabla f`, ""],
    ], [
      ["Which angle does \u2207f make with the level curve?", "90\u00b0."],
      ["In which directions does f not change at first?", "At right angles to \u2207f, along the level curve."],
      ["What do you have to do with a direction vector first?", "Make its length 1."],
      ["In which direction does f fall fastest?", "\u2212\u2207f."],
    ], "gradient steepest"),
    topic("Maxima, minima, Lagrange", "critical lagrange saddle", "", [
      ["Critical points", t`\nabla f = \vec{0}`, "or where it does not exist"],
      ["Second derivative test", t`D = f_{xx} f_{yy} - f_{xy}^2`, "D > 0 and f\u2093\u2093 > 0: minimum; D > 0 and f\u2093\u2093 < 0: maximum; D < 0: saddle"],
      ["Lagrange", t`\nabla f = \lambda \nabla g, \qquad g(x,y) = 0`, "extrema of f on the curve g = 0"],
      ["Taylor, second order", t`f \approx f + f_x h + f_y k + \tfrac{1}{2}\left(f_{xx}h^2 + 2f_{xy}hk + f_{yy}k^2\right)`, "at (a, b), with h = x \u2212 a and k = y \u2212 b"],
    ], [
      ["What does D < 0 mean?", "A saddle point."],
      ["What does D = 0 mean?", "The test says nothing."],
      ["Where can a continuous function on a closed region have its maximum?", "At critical points inside, or on the edge."],
      ["What does Lagrange's condition mean in a picture?", "The level curve of f touches the constraint."],
    ], "critical lagrange taylor2"),
    topic("Curves and arclength", "helix curvetan unitcircle region1", "", [
      ["Velocity and speed", t`\vec{v} = \vec{r}\,'(t), \qquad |\vec{v}| = \sqrt{\dot{x}^2 + \dot{y}^2 + \dot{z}^2}`, ""],
      ["Arclength", t`L = \int_a^b |\vec{r}\,'(t)|\,dt`, ""],
      ["Line from P to Q", t`\vec{r}(t) = (1-t)\,\vec{P} + t\,\vec{Q}, \quad 0 \le t \le 1`, ""],
      ["Circle", t`\vec{r}(t) = \langle h + R\cos t,\ k + R\sin t\rangle, \quad 0 \le t \le 2\pi`, "counterclockwise"],
    ], [
      ["What does r\u2032(t) show?", "The direction of the tangent; its length is the speed."],
      ["Does the arclength depend on the parametrisation?", "No."],
      ["How do you parametrise y = f(x)?", "r(t) = \u27e8t, f(t)\u27e9."],
    ], "arclength"),
    topic("Vector fields, line integrals", "lineint frot frad fcons cylcoord sphcoord", "", [
      ["Line integral", t`\int_C \vec{F} \cdot d\vec{r} = \int_a^b \vec{F}(\vec{r}(t)) \cdot \vec{r}\,'(t)\,dt`, "work along the path"],
      ["Conservative field", t`\vec{F} = \nabla \varphi, \qquad \frac{\partial P}{\partial y} = \frac{\partial Q}{\partial x}`, "F = \u27e8P, Q\u27e9, region without holes"],
      ["Fundamental theorem", t`\int_C \nabla\varphi \cdot d\vec{r} = \varphi(B) - \varphi(A)`, "only the ends count"],
      ["With respect to arclength", t`\int_C f\,ds = \int_a^b f(\vec{r}(t))\,|\vec{r}\,'(t)|\,dt`, ""],
    ], [
      ["What is the integral of a conservative field around a closed curve?", "Zero."],
      ["Is \u27e8\u2212y, x\u27e9 conservative?", "No: \u2202P/\u2202y = \u22121, but \u2202Q/\u2202x = 1."],
      ["What happens to a line integral if you go the other way?", "It changes its sign."],
      ["How do you find a potential?", "Integrate P in x, compare the y-derivative with Q, and find the rest."],
    ], "potential lineintd conserv"),
  ] },
];

/** Every topic with its course: { course, topic, index } */
// What the notes in depth show belongs to the figures of the topic as well
addFigures(ILLUSTRATIONS);
const ART = new Set(ILLUSTRATIONS.map((f) => f.id)), shown = (d) => [...d.parts.flat(), ...d.more.flatMap((m) => [...m.ask, ...m.working])].flatMap((l) => (l.fig && ART.has(l.fig) ? [l.fig] : []));
for (const [id, depth] of Object.entries(DEPTH)) { const [course, index] = id.split(" "), topic = [...LIST, CSSE2310].find((c) => c.id === course).topics[index]; topic.figs = [...new Set([...shown(depth), ...topic.figs])]; topic.week = depth.week; }

// Those of MATH1052 belong to a chapter (m18gradient: chapter 18), and each chapter to a topic
const CHAPTERS = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 3, 4, 4, 4, 5, 6, 6, 6, 7, 8, 8], math = LIST.find((c) => c.id === "MATH1052");
/** The pictures of the past papers belong to the topics of their questions. */
const EXAM = { m27contours: 2, m27circle: 6, m27tan: 0, m27family: 0, m28paths: 3, m28sections: 2, m28drop: 6, m28mountain: 6, m28astroid: 7 };
for (const { id } of [...ILLUSTRATIONS].reverse()) { const chapter = id.match(/^m(\d+)[a-z]/)?.[1]; if (chapter) math.topics[EXAM[id] ?? CHAPTERS[chapter - 1]].figs.unshift(id); }
/** The same for CSSE2310: "c9pointer" is a picture of chapter 9, which is about topic 1. */
const C_CHAPTERS = [2, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 1, 1, 3, 1, 2, 2, 1, 4, 0, 3, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 10, 11, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2, 1, 1, 1, 1, 2, 5, 6, 8, 2, 1]; // the 38th is about the exam
for (const { id } of ILLUSTRATIONS) { const chapter = id.match(/^w3(\d)[a-z]/)?.[1]; if (chapter) math.topics[chapter - 1].figs.push(id); }
/** The topic of each chapter in catalog/2010 */
const CHIP_CHAPTERS = [0, 0, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 7, 5, 6, 6, 6, 6, 6, 8, 8, 9, 6, 6, 6, 6, 6, 6, 8, 8, 6, 5, 6, 5, 5, 5, 7, 6, 6, 6, 6, 6, 8, 8, 8, 8, 7, 6, 6, 6, 6, 6];
for (const { id } of [...ILLUSTRATIONS].reverse()) { const chapter = id.match(/^a(\d\d)[a-z]/)?.[1]; if (chapter) LIST.find((c) => c.id === "CSSE2010").topics[CHIP_CHAPTERS[chapter - 1]].figs.unshift(id); }
for (const { id } of [...ILLUSTRATIONS].reverse()) { const chapter = id.match(/^c(\d+)[a-z]/)?.[1]; if (chapter) CSSE2310.topics[C_CHAPTERS[chapter - 1]].figs.unshift(id); }
/** And the pictures of the guide to the C book. */
CSSE2310.topics[1].figs.push(...ILLUSTRATIONS.map((f) => f.id).filter((id) => /^k(bits|stack|ungetch|qsort|arrays|decl|tree|hash|free)$/.test(id)));
CSSE2310.topics[3].figs.push("kfile");
/** The topic of each chapter in catalog/2300 and catalog/2400; the last one of each is the exam. */
const FIELD_CHAPTERS = [0, 0, 0, 1, 2, 3, 4, 5, 5, 6, 7, 7, 8, 9, 10, 11, 11, 0, 1, 1, 2, 3, 3, 4, 4, 5, 6, 6, 7, 7, 8, 9, 10, 10, 11, 11, 6], DEVICE_CHAPTERS = [0, 1, 1, 2, 2, 2, 2, 3, 4, 5, 6, 7, 7, 8, 8, 9, 0, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5, 6, 7, 7, 8, 8, 8, 9, 2];
for (const { id } of [...ILLUSTRATIONS].reverse()) { const [, kind, chapter] = id.match(/^([uv])(\d\d)[a-z]/) || []; if (kind) LIST.find((c) => c.id === (kind === "u" ? "ELEC2300" : "ELEC2400")).topics[(kind === "u" ? FIELD_CHAPTERS : DEVICE_CHAPTERS)[chapter - 1]].figs.unshift(id); }
/** Pictures of the solved papers: "pq4..." is question 4 of ELEC2300, "eq2..." question 2 of ELEC2400. */
const PAPERS = { pq: ["ELEC2300", [7, 6, 10, 8, 10]], eq: ["ELEC2400", [2, 6, 3, 7, 8]] };
for (const { id } of ILLUSTRATIONS) { const [, kind, n] = id.match(/^([pe]q)(\d)[a-z]/) || []; if (kind) { const [course, topics] = PAPERS[kind]; LIST.find((c) => c.id === course).topics[id === "eq5modes" ? 6 : topics[n - 1]].figs.push(id); } }

/** In the order in which they are shown. */
export const COURSES = ["CSSE2010", "CSSE2310", "ELEC2300", "ELEC2400", "MATH1052"].map((id) => [...LIST, CSSE2310].find((c) => c.id === id));
export const TOPICS = COURSES.flatMap((course) => course.topics.map((topic, index) => ({ course, topic, index, id: `${course.id} ${index}` })));
