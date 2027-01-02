// Colors for code in the texts: C, shell sessions, makefiles. highlight() gives lines of [text, kind].

const WORDS = "auto break case const continue default do else enum extern for goto if inline register restrict return sizeof static struct switch typedef union volatile while NULL true false EOF".split(" ");
const TYPES = "char double float int long short signed unsigned void bool size_t ssize_t FILE time_t pid_t off_t mode_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t uintptr_t va_list pthread_t pthread_mutex_t pthread_cond_t sem_t sigset_t socklen_t".split(" ");
const C = /(\/\*[\s\S]*?(?:\*\/|$(?![\s\S]))|\/\/[^\n]*)|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(^[ \t]*#[ \t]*\w+)|(\b(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)[uUlLfF]*\b)|(\b[A-Za-z_]\w*\b)/gm;
/** AVR assembly: remarks, texts, directives and labels, numbers, registers, instructions at the beginning of a line. */
const ASM = /(;[^\n]*)|("(?:\\.|[^"\n])*"|'(?:\\.|[^'\n])')|(^[ \t]*(?:\w+:|\.\w+))|((?:\b0[xXbB][\da-fA-F]+|\$[\da-fA-F]+|\b\d+)\b)|(\b[rR](?:[12]?\d|3[01])\b|\b[XYZ][+]?(?![\w])|\b(?:SPL|SPH|SREG|DDR[A-D]|PORT[A-D]|PIN[A-D])\b)|(\b[a-z]{2,5}\b(?=\s|$))/gm;
const SHELL = /(#[^\n]*)|("(?:\\.|[^"\\])*"|'[^']*')|(\$\{?[\w?!@#*]+\}?)|(\b(?:if|then|else|elif|fi|for|in|do|done|while|case|esac|function|return|exit)\b)/gm;

/** Pieces of code: [text, kind]; kinds: note, text, pre, number, word, type, call. */
function tokens(code, lang) {
  const out = [], put = (s, kind) => { const last = out[out.length - 1]; if (last && last[1] === kind) last[0] += s; else if (s) out.push([s, kind]); };
  let at = 0;
  // A piece of a program may begin inside of a comment
  const inside = lang === "c" && /^(?:(?!\/\*)[^"'])*?\*\//.exec(code)?.[0];
  if (inside) return [[inside, "note"], ...tokens(code.slice(inside.length), lang)];
  if (lang === "c") for (const m of code.matchAll(C)) {
    put(code.slice(at, m.index));
    const [all, note, text, pre, number, name] = m, call = name && /^\s*\(/.test(code.slice(m.index + all.length));
    put(all, note ? "note" : text ? "text" : pre ? "pre" : number ? "number" : WORDS.includes(name) ? "word" : TYPES.includes(name) ? "type" : call ? "call" : undefined);
    at = m.index + all.length;
  } else if (lang === "asm") for (const m of code.matchAll(ASM)) {
    put(code.slice(at, m.index));
    const word = m[6] && /(^|\n|:)[ \t]*$/.test(code.slice(0, m.index));
    put(m[0], m[1] ? "note" : m[2] ? "text" : m[3] ? "pre" : m[4] ? "number" : m[5] ? "type" : word ? "word" : undefined);
    at = m.index + m[0].length;
  } else if (["sh", "make"].includes(lang)) for (const m of code.matchAll(SHELL)) {
    put(code.slice(at, m.index));
    put(m[0], m[1] ? "note" : m[2] ? "text" : m[3] ? "type" : "word");
    at = m.index + m[0].length;
  }
  put(code.slice(at));
  return out;
}

/** Lines of [text, kind]. In a shell session, what was typed stands out from what the computer says. */
export function highlight(code, lang = "") {
  if (lang === "term") return code.split("\n").map((l) => (/^(\$|>|\(gdb\)) /.test(l) ? [[l.match(/^\S+ /)[0], "note"], [l.replace(/^\S+ /, ""), "typed"]] : [[l]]));
  const lines = [[]];
  for (const [text, kind] of tokens(code, lang)) text.split("\n").forEach((s, i) => { if (i) lines.push([]); if (s) lines[lines.length - 1].push(kind ? [s, kind] : [s]); });
  return lines;
}
/** Colors on the page and in the book; they can be read on white and on black. */
export const CODE_COLORS = { note: "#7d8794", text: "#2e9e44", pre: "#b45cd6", number: "#d9730d", word: "#7c5cff", type: "#0e8fa0", call: "#2f7bf6", typed: null };
