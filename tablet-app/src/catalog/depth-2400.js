// The topics of ELEC2400 in depth. See depth-2300.js for the form.

const t = String.raw, x = (tex) => ({ tex }), fig = (id) => ({ fig: id }), table = (...rows) => ({ table: rows });

export const DEPTH_2400 = [
  { // Circuit analysis
    week: "1",
    parts: [
      ["The tool for the whole course", t`Every transistor circuit is turned into a linear circuit with a few nodes, twice: once for DC, once for the signal. Nodal analysis solves both.`, fig("inodal"), t`Units that fit together: volts, kΩ and mA. Then no powers of ten are needed until the end.`],
      ["Changing the form of a source", t`A voltage source with a series resistor and a current source with a parallel resistor are the same thing seen from outside. Changing the form often makes parallel branches that can be combined at once.`, fig("isrcchange")],
      ["Input resistance with a dependent source", t`Transistor models contain dependent sources, and those must not be switched off. To find the resistance at two terminals: switch off only the independent sources, connect a test voltage $v_x$, calculate the current $i_x$, divide.`, t`Example that comes back all the time: a resistor $R_E$ below a transistor. At the base flows $i_b$, in the resistor $(\beta+1)i_b$. So the base sees`, x(t`R_{in} = \frac{v_b}{i_b} = r_\pi + (\beta+1)R_E`), t`The other way round, from the emitter everything at the base looks $\beta+1$ times smaller.`],
      ["Superposition: DC and signal apart", t`A voltage in an amplifier is a constant plus a small change. In a linear circuit both can be calculated on their own and added: capital letters $V_{CE}$ for DC, small ones $v_{ce}$ for the signal, mixed $v_{CE}$ for the sum. That is the foundation of all amplifier calculations.`],
    ],
    uses: [["Loading", t`A stage with 5 kΩ output feeding one with 5 kΩ input loses half of its voltage. Whoever sees two dividers in an amplifier has understood most of topic 5.`], ["Measuring", t`A multimeter with 10 MΩ hardly disturbs a circuit with kΩ, but it halves the voltage of a 10 MΩ divider.`]],
    more: [
      { ask: [t`A source $v_s$ with 1 kΩ feeds $r_\pi = 2$ kΩ. A dependent current source $0.05\,v_\pi$ (A) draws current through 3 kΩ. Find the gain $v_o/v_s$, and $R_{out}$ seen at the 3 kΩ.`], working: [x(t`v_\pi = v_s\,\frac{2}{1+2} = 0.667\,v_s, \qquad v_o = -0.05\,v_\pi\cdot3000 = -150\,v_\pi`), x(t`\frac{v_o}{v_s} = -150\cdot0.667 = -100`), t`For $R_{out}$ switch off $v_s$. Then $v_\pi = 0$, the dependent source delivers nothing, and only 3 kΩ are left.`] },
    ],
  },
  { // Diodes
    week: "2",
    parts: [
      ["What happens at the junction", t`Where p and n touch, electrons and holes find each other and disappear. What stays behind are charged atoms that cannot move: the depletion region with a field from n to p. It is a hill for all further charges. A forward voltage makes the hill lower, a reverse voltage makes it higher.`, fig("ipn"), t`The share of charges with enough energy to climb a hill falls exponentially with its height. That is where the exponential law comes from. 60 mV more give ten times the current; each °C lowers $V_D$ by about 2 mV.`],
      ["Choosing a model", fig("idiodemodels"), t`Method for circuits with several diodes: guess which conduct; replace those by 0.7 V, the others by gaps; calculate; check that every conducting one has a current in the right direction and every other one less than 0.7 V. If anything contradicts, guess again.`, t`For a small signal on top of a DC current the curve is replaced by its tangent, a resistor $r_d = V_T/I_D$: 25 Ω at 1 mA.`],
      ["From AC to DC", fig("ibridge"), t`A capacitor holds the voltage up between two peaks. If the ripple is small, the load current is nearly constant, and the loss of voltage is $\Delta V = I\,\Delta t/C$.`, fig("irippleart"), table(["", "Half wave", "Bridge"], ["Diode drops", "1", "2"], ["Ripple", "I/(fC)", "I/(2fC)"], ["Reverse voltage per diode", "2Vₘ − 0.7", "Vₘ − 0.7"], ["Diodes", "1", "4"])],
      ["Zener diodes", t`Beyond a certain reverse voltage the current rises steeply while the voltage hardly changes. That makes a simple regulator:`, fig("izenerreg"), t`Two cases to check when designing: least input voltage and largest load (does any current remain for the diode?), and highest input voltage without load (does the diode survive the power?).`],
      ["Shaping signals", fig("iclipper"), t`With a capacitor in front, diodes can also shift a signal as a whole (clamp), or add up peaks (voltage doubler).`],
    ],
    uses: [["Protection of inputs", t`Two diodes to the supplies at each pin of a chip lead away static discharge.`], ["Flyback diode", t`Across every relay and motor: when the transistor switches off, the current of the coil goes on through the diode.`], ["LEDs and solar cells", t`An LED needs 2 to 3 V and a series resistor: $(5-2)/330 = 9$ mA. A solar cell is the same junction in reverse: light makes charges, the field separates them.`]],
    more: [
      { ask: [t`Design a supply: 12 V (effective, 50 Hz), bridge, load 500 mA, ripple at most 1.5 V. Find C, the average output, and the reverse voltage of the diodes.`], working: [x(t`V_m = 12\sqrt2 = 17.0\,\mathrm V, \qquad V_{peak} = 17.0 - 1.4 = 15.6\,\mathrm V`), x(t`C = \frac{I}{2fV_r} = \frac{0.5}{100\cdot1.5} = 3300\,\mathrm{\mu F}`), x(t`V_{avg} \approx 15.6 - 0.75 = 14.8\,\mathrm V, \qquad PIV = 17.0 - 0.7 = 16.3\,\mathrm V`)] },
      { ask: [t`A Zener regulator: input 12 to 15 V, $V_Z = 5.1$ V, load 0 to 30 mA, the diode needs at least 5 mA. Find $R_S$ and the power of the diode.`], working: [t`Worst case for the current: lowest input, full load.`, x(t`R_S \le \frac{12-5.1}{30+5\,\mathrm{mA}} = 197\,\Omega \ \rightarrow\ 180\,\Omega`), t`Worst case for the heat: highest input, no load.`, x(t`I_Z = \frac{15-5.1}{180} = 55\,\mathrm{mA}, \qquad P_Z = 5.1\cdot55\,\mathrm{mA} = 0.28\,\mathrm W`), t`A 0.5 W type is enough.`] },
    ],
  },
  { // Bipolar transistors
    week: "3 and 4",
    parts: [
      ["How it works inside", fig("ibjtflow"), t`The forward voltage at base and emitter sends electrons into the base. It is so thin that nearly all fall into the collector before they meet a hole. So the small base current pays only for the few that get lost. More exactly, $V_{BE}$ controls the current; $\beta$ varies between 100 and 300 for the same type. Good circuits do not depend on it.`],
      ["Three regions", fig("ibjtregions"), t`Test: assume active, calculate $V_{CE}$. If it comes out below 0.2 V, the transistor is saturated: then set $V_{CE} = 0.2$ V, and $I_C$ is decided by the outer circuit, with $I_C < \beta I_B$.`],
      ["Setting the operating point", t`Divider with emitter resistor: replace $R_1, R_2$ by $V_{BB} = V_{CC}\frac{R_2}{R_1+R_2}$ and $R_B = R_1\parallel R_2$, then go around the base loop:`, x(t`I_B = \frac{V_{BB}-0.7}{R_B + (\beta+1)R_E}, \qquad V_{CE} = V_{CC} - I_CR_C - I_ER_E`), t`Why is $R_E$ there? If $I_C$ rises, the emitter rises, $V_{BE}$ gets smaller, and $I_C$ falls again: feedback. If $R_B \ll (\beta+1)R_E$, then $I_C \approx (V_{BB}-0.7)/R_E$, with no $\beta$ in it. Rule of thumb: a third of $V_{CC}$ each for $R_C$, $V_{CE}$ and $R_E$.`],
      ["From DC to the signal", fig("idcac"), t`$g_m$ is the slope of the exponential at the operating point: $g_m = dI_C/dV_{BE} = I_C/V_T$. The model holds for $v_{be}$ up to about 10 mV.`, table(["", "Formula", "at Iᴄ = 1 mA, β = 100"], ["gₘ", "Iᴄ / Vᴛ", "40 mS"], ["rπ", "β / gₘ", "2.5 kΩ"], ["rₒ", "Vᴀ / Iᴄ", "100 kΩ (Vᴀ = 100 V)"])],
      ["Gain of the common emitter stage", fig("icewave"), t`With the emitter at signal ground: $v_o = -g_mv_\pi(R_C\parallel R_L\parallel r_o)$. Without the bypass capacitor the emitter follows the base, and`, x(t`A_v = -\frac{\beta R_C}{r_\pi+(\beta+1)R_E} \approx -\frac{R_C}{R_E}`), t`Less gain, but exact, with less distortion and a larger input resistance. Often $R_E$ is divided, and only a part is bypassed.`],
      ["Three stages compared", fig("iconfigs"), t`Which terminal is common? The one that is neither input nor output for the signal. The common base stage has no Miller effect and is used at high frequencies.`],
    ],
    uses: [["Switch for a relay or an LED strip", t`Base current = $I_C/\beta$ times a safety factor of 5 to 10, so that it is certainly saturated. Loss: only $0.2\,\mathrm V\cdot I_C$.`], ["Audio preamplifier", t`Common emitter for the gain, emitter follower behind it to drive the cable.`], ["Temperature sensor", t`$V_{BE}$ falls by 2 mV for each degree; the difference of two junctions gives an exact thermometer, built into every processor.`]],
    more: [
      { ask: [t`$V_{CC} = 10$ V, $R_1 = 82$ kΩ, $R_2 = 18$ kΩ, $R_C = 3.3$ kΩ, $R_E = 1$ kΩ (bypassed), β = 100, source 1 kΩ, load 10 kΩ. Find Q, $A_v$ and the gain from the source.`], working: [x(t`V_{BB} = 1.8\,\mathrm V, \quad R_B = 14.8\,\mathrm{k\Omega}, \quad I_B = \frac{1.1}{14.8+101} = 9.50\,\mathrm{\mu A}`), x(t`I_C = 0.95\,\mathrm{mA}, \qquad V_{CE} = 10 - 0.95\cdot3.3 - 0.96\cdot1 = 5.9\,\mathrm V`), x(t`g_m = \frac{0.95}{25} = 38\,\mathrm{mS}, \qquad r_\pi = \frac{100}{0.038} = 2.63\,\mathrm{k\Omega}`), x(t`A_v = -g_m(R_C\parallel R_L) = -38\cdot2.48 = -94`), x(t`R_{in} = 14.8\parallel2.63 = 2.23\,\mathrm{k\Omega}, \qquad \frac{v_o}{v_s} = -94\cdot\frac{2.23}{3.23} = -65`)] },
      { ask: [t`A transistor (β ≥ 100) should switch a relay of 12 V, 80 mA from a 3.3 V output. Find the base resistor.`], working: [t`Needed: at least 0.8 mA. With a factor of 5 for certain saturation: 4 mA.`, x(t`R_B = \frac{3.3-0.7}{4\,\mathrm{mA}} = 650\,\Omega \ \rightarrow\ 680\,\Omega`), t`Loss in the transistor: $0.2\cdot0.08 = 16$ mW. Do not forget the diode across the relay.`] },
    ],
  },
  { // Multistage amplifiers
    week: "5",
    parts: [
      ["Loading", t`Each stage is a voltage source with an output resistance, and the next one is its load.`, fig("icascade"), t`Way to work: from the last stage to the first one, because the input resistance of each stage is needed as the load of the one before. Coupling capacitors separate the operating points, so DC can be calculated for each stage alone.`],
      ["Which stage goes where?", table(["Place", "Stage", "Reason"], ["Input", "CE or differential pair", "gain, high input resistance"], ["Middle", "CE", "much voltage gain"], ["Output", "emitter follower, class AB", "low output resistance"]), t`Decibels turn the product into a sum: $A_{dB} = 20\log|A|$. Factor 10 is 20 dB, factor 2 is 6 dB, half is −6 dB.`],
      ["Cascode and Darlington", t`Cascode: a common base stage on top of a common emitter one. The lower transistor has only a gain of about −1, so there is hardly any Miller effect, and the output resistance is very high. Darlington: two transistors in a row with $\beta = \beta_1\beta_2$, but 1.4 V at the base.`],
      ["Output stages", fig("iclassab"), t`The efficiency compares the power of the signal in the load with that from the supply. For class B with full swing it is $\pi/4 = 78$ %. The transistors get hottest not at full power, but at $V_o = 2V_{CC}/\pi$.`],
      ["Feedback", t`Feed a part of the output back to the input and subtract it. Gain is lost, but nearly everything else gets better.`, fig("ifeedback"), t`With the loop gain $A\beta$: errors, distortion and changes of A shrink by $1+A\beta$, bandwidth grows by the same factor, and resistances move towards the ideal ones. The price: if the phase in the loop turns by 180° while $|A\beta|$ is still 1 or more, it oscillates.`],
    ],
    uses: [["Hi-fi amplifier", t`Differential pair, common emitter, class AB, and feedback around all of it: the same plan as inside an op-amp.`], ["Oscillators", t`Feedback with the wrong sign on purpose: at the frequency where the loop turns by 360° with a gain of 1, a sine appears.`]],
    more: [
      { ask: [t`Two equal CE stages: $g_m = 40$ mS, $r_\pi = 2.5$ kΩ, $R_C = 5$ kΩ, $R_B$ negligible (large). The source has 500 Ω, the load is 5 kΩ. Find the total gain.`], working: [t`Second stage: load $5\parallel5 = 2.5$ kΩ, so $A_2 = -40\cdot2.5 = -100$.`, t`First stage: its load is $R_C\parallel r_\pi = 5\parallel2.5 = 1.67$ kΩ, so $A_1 = -66.7$.`, x(t`\frac{v_o}{v_s} = \frac{2.5}{0.5+2.5}\cdot(-66.7)\cdot(-100) = 5560 = 74.9\,\mathrm{dB}`)] },
      { ask: [t`An amplifier with $A = 2000 \pm 20$ % gets feedback with $\beta = 0.02$. Find the gain and how much it still changes.`], working: [x(t`A_f = \frac{2000}{1+40} = 48.8`), x(t`A = 1600: \ \frac{1600}{33} = 48.5, \qquad A = 2400: \ \frac{2400}{49} = 49.0`), t`From 20 % remain about 0.5 %.`] },
    ],
  },
  { // Amplifier models
    week: "6",
    parts: [
      ["Three numbers instead of a circuit", t`However many transistors are inside: for small signals an amplifier is an input resistance, a source that depends on the input, and an output resistance.`, fig("ifourmodels"), t`Which form is natural depends on the resistances. If $R_i$ is large and $R_o$ small, it is a voltage amplifier; the other way round, a current amplifier.`],
      ["Measuring the numbers", t`$A_{vo}$: input voltage, output open, divide. $R_o$: load the output until the voltage has fallen to half; the load then equals $R_o$. $R_i$: put a known resistor in front and see how much voltage remains.`],
      ["What the ideal looks like", table(["Amplifier", "Rᵢ", "Rₒ", "Example"], ["Voltage", "∞", "0", "op-amp circuit"], ["Current", "0", "∞", "current mirror"], ["Transconductance", "∞", "∞", "MOSFET"], ["Transresistance", "0", "0", "photodiode amplifier"])],
      ["Gains and decibels", t`Current gain $A_i = A_vR_i/R_L$, power gain $G = A_vA_i = A_v^2R_i/R_L$.`, x(t`G_{dB} = 10\log G, \qquad A_{dB} = 20\log|A_v|`), t`Both dB values are equal only if $R_i = R_L$. An emitter follower has a voltage gain below 1 and still a large power gain: that is its job.`],
    ],
    uses: [["Photodiode", t`Light makes a current of 1 µA; a transresistance amplifier with 1 MΩ turns it into 1 V.`], ["Audio line", t`Outputs have about 100 Ω, inputs 10 kΩ or more. So one output can feed several inputs without loss.`]],
    more: [
      { ask: [t`An amplifier shows 10 V without load and 8 V with 100 Ω, for 50 mV at its input. A resistor of 10 kΩ in front makes the output fall to 60 %. Find all three numbers, and the power gain with 100 Ω.`], working: [x(t`A_{vo} = \frac{10}{0.05} = 200, \qquad 8 = 10\,\frac{100}{100+R_o} \ \Rightarrow\ R_o = 25\,\Omega`), x(t`0.6 = \frac{R_i}{R_i+10} \ \Rightarrow\ R_i = 15\,\mathrm{k\Omega}`), x(t`A_v = \frac{8}{0.05} = 160, \qquad G = 160^2\cdot\frac{15\,000}{100} = 3.84\cdot10^6 = 65.8\,\mathrm{dB}`)] },
    ],
  },
  { // Current sources
    week: "7",
    parts: [
      ["Why chips use currents", t`Resistors take a lot of area on a chip and are not exact. Transistors are small, and two beside each other are nearly equal. So one reference current is copied to wherever an operating point is needed.`, fig("imirrorart"), t`Where does the error $2/\beta$ come from? The reference has to deliver both base currents: $I_{REF} = I_C + 2I_C/\beta$. Transistors with m times the emitter area deliver m times the current.`],
      ["The output side", fig("icompliance"), t`Two questions decide how good a source is: how large is $r_o$, and down to which voltage does it work? $r_o = V_A/I_O$ also means that the copy is a little larger if $V_{CE}$ is larger, by $V_{CE}/V_A$.`],
      ["Better mirrors", table(["Circuit", "Error", "Output resistance"], ["Simple", "2/β", "rₒ"], ["With helper transistor", "2/β²", "rₒ"], ["Wilson", "2/β²", "βrₒ/2"], ["Cascode", "4/β", "βrₒ"]), t`Widlar source for µA: a resistor at one emitter takes a part of the base voltage, $\Delta V_{BE} = I_OR_E = V_T\ln(I_{REF}/I_O)$. 60 mV less make a tenth of the current.`],
      ["Active loads", t`Put a current source in the place of $R_C$. For DC it needs only 0.2 V, for the signal it is $r_o$, 100 kΩ and more. The gain becomes $-g_m(r_o\parallel r_o) = -V_A/(2V_T)$: about −2000 from a single stage, independent of the current.`],
    ],
    uses: [["Inside of every op-amp", t`One reference sets the currents of all stages. That is why a data sheet gives one supply current.`], ["LED drivers", t`Equal brightness needs equal currents, not equal voltages.`]],
    more: [
      { ask: [t`A mirror with $V_{CC} = 12$ V should deliver 2 mA (β = 150, $V_A = 80$ V). Find R, the true $I_O$ at $V_{CE} = 0.7$ V, and at 10 V.`], working: [x(t`R = \frac{12-0.7}{2\,\mathrm{mA}} = 5.65\,\mathrm{k\Omega}, \qquad I_O = \frac{2}{1+2/150} = 1.974\,\mathrm{mA}`), x(t`r_o = \frac{80}{1.974\,\mathrm{mA}} = 40.5\,\mathrm{k\Omega}`), x(t`I_O(10\,\mathrm V) = 1.974 + \frac{9.3}{40.5} = 2.20\,\mathrm{mA}`), t`The Early effect matters more here (+11 %) than the base currents (−1.3 %).`] },
      { ask: [t`Design a Widlar source: 20 µA from $I_{REF} = 0.5$ mA.`], working: [t`The current shall be 25 times smaller, so $V_{BE}$ has to be $25\,\mathrm{mV}\cdot\ln25 = 80$ mV smaller. This voltage lies at $R_E$:`, x(t`R_E = \frac{V_T}{I_O}\ln\frac{I_{REF}}{I_O} = \frac{25\,\mathrm{mV}}{20\,\mathrm{\mu A}}\ln25 = 4.02\,\mathrm{k\Omega}`)] },
    ],
  },
  { // Differential amplifiers
    week: "8",
    parts: [
      ["Signal and disturbance", t`Two lines side by side catch the same hum. If the signal is the difference between them, everything they have in common can be removed.`, fig("idmcm"), t`Each pair of voltages can be written as $v_{1,2} = v_{ic} \pm v_{id}/2$. By superposition each part is calculated alone.`],
      ["Half circuits", t`For the difference signal one side goes up as much as the other goes down. The point between the emitters does not move: ground for the signal. For the common signal both sides do the same, so $R_{EE}$ can be split into two times $2R_{EE}$.`, fig("ihalfcircuits"), x(t`CMRR = \left|\frac{A_d}{A_{cm}}\right| = g_mR_{EE}, \qquad R_{id} = 2r_\pi`), t`So $R_{EE}$ must be large for signals, yet carry the current without losing much voltage: a current source.`],
      ["Large signals", fig("idtransfer"), t`$I_{C1} = I_{EE}/(1+e^{-v_{id}/V_T})$. With 100 mV nearly all of the current is on one side: the pair works as a switch. Resistors in the emitters make the linear range wider and the gain smaller.`],
      ["Current mirror as load", t`A mirror turns the current of the left side around and adds it to the right side. So the output gets the whole difference although it has only one end, and the gain is $g_m(r_{o2}\parallel r_{o4})$.`],
      ["Real pairs", t`Small differences between the transistors act like a voltage at the input: offset, 1 to 5 mV. The input needs the base current $I_{EE}/(2\beta)$. With MOSFETs it is practically zero, but the offset is larger.`],
    ],
    uses: [["Balanced microphone cables", t`The signal runs on two wires with opposite sign. 50 m of cable and still no hum.`], ["USB, Ethernet, HDMI", t`Differential pairs on every fast cable: less radiation, less disturbance, smaller voltages.`], ["ECG", t`1 mV from the heart, 1 V of mains hum on the body: that needs a CMRR of 100 dB.`]],
    more: [
      { ask: [t`A pair with $I_{EE} = 0.4$ mA, $R_C = 20$ kΩ and β = 100 has a simple mirror with $V_A = 100$ V as its current source. Inputs: 2 mV difference, 50 mV of hum on both. Find both outputs at one collector and the CMRR.`], working: [x(t`g_m = \frac{0.2}{25} = 8\,\mathrm{mS}, \qquad R_{EE} = \frac{100}{0.4\,\mathrm{mA}} = 250\,\mathrm{k\Omega}`), x(t`A_d = \frac{8\cdot20}{2} = 80, \qquad A_{cm} = -\frac{20}{500} = -0.04`), x(t`v_{signal} = 80\cdot2 = 160\,\mathrm{mV}, \qquad v_{hum} = 0.04\cdot50 = 2\,\mathrm{mV}`), x(t`CMRR = \frac{80}{0.04} = 2000 = 66\,\mathrm{dB}, \qquad R_{id} = 2\cdot\frac{100}{0.008} = 25\,\mathrm{k\Omega}`), t`At the input the hum was 25 times as large as the signal, at the output it is 80 times smaller.`] },
    ],
  },
  { // Field-effect transistors
    week: "9 and 10",
    parts: [
      ["The channel", t`The gate is insulated by an oxide of a few nm. A positive voltage draws electrons to the surface; above the threshold $V_t$ they form a channel from source to drain. No current flows into the gate, only its capacitance must be charged.`, fig("imoschannel")],
      ["Where the equations come from", t`Charge in the channel at the place y: proportional to $V_{GS}-V_t-V(y)$. Current = charge × speed, the same everywhere. Integrating from source to drain gives`, x(t`I_D = k\left[(V_{GS}-V_t)V_{DS}-\tfrac12V_{DS}^2\right], \qquad k = \mu_nC_{ox}\frac WL`), t`At $V_{DS} = V_{GS}-V_t$ no charge is left at the drain end (pinch-off). From there on the current stays as it is.`, fig("imosregionsart"), t`The designer chooses W/L. k has the unit A/V².`],
      ["Operating point", t`With a divider at the gate and $R_S$ below: $V_G$ is known at once, since no gate current flows. Then $V_{GS} = V_G - I_DR_S$ and $I_D = \frac k2(V_{GS}-V_t)^2$ give a quadratic equation. Only the solution with $V_{GS} > V_t$ is real. At the end always check $V_{DS} \ge V_{GS}-V_t$.`],
      ["Small signals", x(t`g_m = k(V_{GS}-V_t) = \sqrt{2kI_D} = \frac{2I_D}{V_{GS}-V_t}, \qquad r_o = \frac{1}{\lambda I_D}`), t`The model is that of the BJT without $r_\pi$. For the same current $g_m$ is much smaller: at 1 mA and 0.5 V overdrive 4 mS instead of 40 mS.`, fig("imosconfigs")],
      ["As a switch: CMOS", t`An NMOS pulls down, a PMOS pulls up; exactly one of them conducts. At rest nothing flows. Power is needed only for switching: $P = \alpha CV^2f$. That is why a lower supply voltage saves so much.`, table(["", "BJT", "MOSFET"], ["Controlled by", "Vʙᴇ, with base current", "Vɢs, no current"], ["Law", "exponential", "square"], ["gₘ at 1 mA", "40 mS", "some mS"], ["As a switch", "0.2 V", "Rᴅs(on), mΩ"], ["Strong in", "gain, exactness", "input resistance, logic, power"])],
    ],
    uses: [["Processors", t`Billions of switches of some nm. At 1 V instead of 1.2 V the same circuit needs 31 % less power.`], ["Motor control and power supplies", t`5 mΩ at 20 A lose only 2 W; a BJT with 0.2 V would lose 4 W and need base current as well.`], ["Input of measuring instruments", t`Input resistances of 10¹² Ω, for pH probes and charge sensors.`]],
    more: [
      { ask: [t`$V_{DD} = 12$ V, $R_{G1} = 700$ kΩ, $R_{G2} = 500$ kΩ, $R_S = 1$ kΩ, $R_D = 2$ kΩ, k = 2 mA/V², $V_t = 1$ V. Find the operating point.`], working: [x(t`V_G = 12\cdot\frac{500}{1200} = 5\,\mathrm V, \qquad V_{GS} = 5 - I_D`), t`With $u = V_{GS}-1 = 4 - I_D$ and $I_D = u^2$ (in mA):`, x(t`u = 4 - u^2 \ \Rightarrow\ u = \frac{-1+\sqrt{17}}{2} = 1.56\,\mathrm V, \qquad I_D = 2.44\,\mathrm{mA}`), x(t`V_{DS} = 12 - 2.44\cdot3 = 4.68\,\mathrm V > 1.56\,\mathrm V \quad\text{saturation}`), t`The other solution, u = −2.56 V, would mean $V_{GS} < V_t$: impossible.`] },
      { ask: [t`The same transistor with $R_S$ bypassed and a load of 10 kΩ. Find $g_m$ and the gain. How large is it without the bypass capacitor?`], working: [x(t`g_m = 2\cdot1.56 = 3.12\,\mathrm{mS}, \qquad A_v = -3.12\cdot(2\parallel10) = -3.12\cdot1.667 = -5.2`), x(t`A_v = -\frac{g_m(R_D\parallel R_L)}{1+g_mR_S} = -\frac{5.2}{4.12} = -1.26`)] },
    ],
  },
  { // Operational amplifiers
    week: "11 and 12",
    parts: [
      ["The two rules and where they come from", t`An op-amp multiplies the difference of its inputs by $A \approx 10^5$. If the output is to be a few volts, the difference can only be some 10 µV: practically zero. This holds only with negative feedback and as long as the output is not at its limit.`, fig("ioarules")],
      ["Four basic circuits", fig("ioagrid"), t`How to derive the difference amplifier with superposition: $v_2 = 0$ gives an inverting amplifier, $-\frac{R_2}{R_1}v_1$. $v_1 = 0$ gives a non-inverting one behind a divider: $\frac{R_2}{R_1+R_2}\left(1+\frac{R_2}{R_1}\right)v_2 = \frac{R_2}{R_1}v_2$.`],
      ["Instrumentation amplifier", t`The difference amplifier loads its sources, and changing the gain needs two equal resistors. Three op-amps solve both:`, fig("iinstr"), t`Why does it work? Both ends of $R_G$ follow the inputs, so the current is $(v_1-v_2)/R_G$. It flows through all three resistors in the row: $v_{o1}-v_{o2} = (v_1-v_2)(1+2R/R_G)$. A common voltage makes no current in $R_G$, so it passes only with a gain of 1 and is then removed.`],
      ["Limits of real op-amps", table(["Property", "Typical (741 / modern)", "Effect"], ["Gain-bandwidth product", "1 MHz / 10 MHz", "gain × bandwidth is constant"], ["Slew rate", "0.5 V/µs / 20 V/µs", "steep edges become ramps"], ["Offset voltage", "2 mV / 0.1 mV", "error × gain at the output"], ["Bias current", "80 nA / 1 pA", "voltage drop at large resistors"], ["Output swing", "±13 V at ±15 V", "clipping"])],
      ["Positive feedback: the Schmitt trigger", t`Feed the output back to the + input and it can only be at one of its limits. Each has its own threshold, so noise cannot make it jump back and forth.`, fig("ischmittart")],
    ],
    uses: [["Active filters", t`An RC element in the feedback gives a low-pass with gain and without loading: $f_c = 1/(2\pi R_fC)$.`], ["Load cells and thermocouples", t`10 mV of signal on 2.5 V of common voltage: a case for the instrumentation amplifier.`], ["Audio mixer", t`A summing amplifier: each channel has its own resistor, and the virtual ground keeps them from influencing each other.`]],
    more: [
      { ask: [t`Design an instrumentation amplifier with a gain of 500 ($R = 25$ kΩ, $R_1 = R_2 = 10$ kΩ). A sensor gives 0 to 8 mV on 2.5 V. Which output voltage results, and how large is the error if the CMRR is 90 dB?`], working: [x(t`1 + \frac{2\cdot25}{R_G} = 500 \ \Rightarrow\ R_G = \frac{50\,000}{499} = 100.2\,\Omega`), x(t`v_o = 0 \dots 500\cdot8\,\mathrm{mV} = 4\,\mathrm V`), x(t`A_{cm} = \frac{500}{10^{90/20}} = 0.0158, \qquad v_{err} = 0.0158\cdot2.5 = 40\,\mathrm{mV}`), t`That is 1 % of the full range, and constant: it can be subtracted.`] },
      { ask: [t`An op-amp with 3 MHz GBW and 1 V/µs amplifies 20 times. Up to which frequency for an output of 0.1 V, and of 5 V amplitude?`], working: [x(t`f_H = \frac{3\,\mathrm{MHz}}{20} = 150\,\mathrm{kHz}`), x(t`f_{SR} = \frac{SR}{2\pi V_m} = \frac{10^6}{2\pi\cdot5} = 31.8\,\mathrm{kHz}, \qquad (0.1\,\mathrm V: 1.6\,\mathrm{MHz})`), t`Small signals are limited by the bandwidth (150 kHz), large ones by the slew rate (32 kHz).`] },
    ],
  },
  { // Frequency response
    week: "see your course page",
    parts: [
      ["One capacitor, one corner", t`At its corner frequency the reactance of the capacitor equals the resistance it sees. There the gain has fallen to $1/\sqrt2$ (−3 dB, half of the power) and the phase by 45°.`, fig("ibodeasym"), t`A logarithmic scale turns the curve into straight lines, and products of factors into sums of curves. So the Bode plot of a whole amplifier is drawn factor by factor.`],
      ["The three parts of the curve", fig("iampresp"), t`Low end: coupling and bypass capacitors have not yet become short circuits. For each: the others are wires, find R between its ends, $f = 1/(2\pi RC)$. The highest of them counts. The bypass capacitor sees the small $1/g_m$, so it usually decides.`, t`High end: the small capacitances of the transistor (pF) begin to shunt the signal. Here the lowest corner counts.`],
      ["Miller effect", fig("imillerart"), t`Derivation: the current into C is $j\omega C(v_1-v_2) = j\omega C(1+A)v_1$. So from the input it looks like $C(1+A)$. This is why much gain and much bandwidth do not go together in one stage. Ways out: a small source resistance, a cascode, a common base stage.`],
      ["Several stages", t`Two equal corners give −6 dB there, so the bandwidth shrinks: for n equal stages by $\sqrt{2^{1/n}-1}$, for two 0.64. For different corners a good estimate is $1/f_H \approx 1/f_1 + 1/f_2 + \dots$`],
      ["Rise time", t`The same limit in the time domain: a step needs $t_r = 0.35/f_H$ from 10 to 90 %. A 100 MHz oscilloscope therefore shows nothing faster than 3.5 ns.`],
    ],
    uses: [["Audio", t`20 Hz to 20 kHz: the coupling capacitors decide how deep the bass is.`], ["Oscilloscope probe", t`10 MΩ in parallel with 15 pF: at 100 MHz these are only 100 Ω, and the probe loads the circuit.`]],
    more: [
      { ask: [t`A CE stage: $R_s = 1$ kΩ, $R_B\parallel r_\pi = 2$ kΩ, $g_m = 40$ mS, $R_C\parallel R_L = 2.5$ kΩ, $C_\pi = 20$ pF, $C_\mu = 3$ pF. Coupling capacitor 1 µF, bypass 100 µF. Find $f_L$, $f_H$ and the mid-band gain.`], working: [x(t`A_v = -40\cdot2.5 = -100, \qquad \frac{v_o}{v_s} = -100\cdot\frac{2}{3} = -66.7`), t`Low end. Coupling: $R = 1+2 = 3$ kΩ gives 53 Hz. Bypass: it sees about $1/g_m = 25$ Ω (plus a small share of the source):`, x(t`f_L \approx \frac{1}{2\pi\cdot25\cdot10^{-4}} = 64\,\mathrm{Hz}`), t`High end with Miller:`, x(t`C_{in} = 20 + 3\cdot101 = 323\,\mathrm{pF}, \qquad R = 1\parallel2 = 667\,\Omega`), x(t`f_H = \frac{1}{2\pi\cdot667\cdot323\cdot10^{-12}} = 739\,\mathrm{kHz}`)] },
    ],
  },
];
