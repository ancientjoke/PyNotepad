// The text editor for code. It is a file of its own, loaded when the first code is opened.

import { autocompletion, closeBrackets, closeBracketsKeymap, completeAnyWord, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentLess, indentMore, indentWithTab, redo, redoDepth, toggleComment, undo, undoDepth } from "@codemirror/commands";
import { cpp } from "@codemirror/lang-cpp";
import { python } from "@codemirror/lang-python";
import { bracketMatching, foldGutter, foldKeymap, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { lintGutter, setDiagnostics } from "@codemirror/lint";
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorSelection, EditorState } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, rectangularSelection } from "@codemirror/view";
import { highlightTree, tags as t } from "@lezer/highlight";

const LOOK = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword], class: "hl-key" }, { tag: [t.typeName, t.standard(t.typeName), t.className], class: "hl-type" },
  { tag: [t.string, t.special(t.string), t.character, t.docString], class: "hl-text" }, { tag: [t.number, t.bool, t.null, t.atom], class: "hl-number" }, { tag: [t.comment, t.lineComment, t.blockComment], class: "hl-note" },
  { tag: [t.function(t.variableName), t.function(t.definition(t.variableName)), t.function(t.propertyName)], class: "hl-call" }, { tag: [t.processingInstruction, t.meta, t.macroName], class: "hl-pre" }, { tag: t.invalid, class: "hl-wrong" },
]);
const languages = { py: () => python(), c: () => cpp(), h: () => cpp() };
export const languageOf = (name) => name.split(".").pop().toLowerCase();

const C_WORDS = ("auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while bool true false NULL size_t uint8_t uint16_t uint32_t int8_t int16_t int32_t " +
  "printf scanf fprintf sprintf snprintf sscanf puts putchar getchar fgets fputs fopen fclose fread fwrite feof stdin stdout stderr malloc calloc realloc free exit abs rand srand qsort atoi atof strtol strlen strcpy strncpy strcat strcmp strncmp strchr strstr strtok memcpy memset memcmp isalpha isdigit isspace toupper tolower sqrt pow sin cos tan exp log log10 floor ceil fabs fmod time clock assert").split(" ");
const C_SNIPPETS = [["#include <stdio.h>", "#include <stdio.h>"], ["#include <stdlib.h>", "#include <stdlib.h>"], ["#include <string.h>", "#include <string.h>"], ["#include <math.h>", "#include <math.h>"], ["#include <stdint.h>", "#include <stdint.h>"], ["#include <stdbool.h>", "#include <stdbool.h>"]];
const cWords = (context) => { const word = context.matchBefore(/#?\w[\w <.]*/); if (!word || (word.from === word.to && !context.explicit)) return null; if (word.text.startsWith("#")) return { from: word.from, options: C_SNIPPETS.map(([label]) => ({ label, type: "keyword" })) }; const own = context.matchBefore(/\w+/); return own && own.text.length > 1 ? { from: own.from, options: C_WORDS.map((label) => ({ label, type: /^[a-z]+$/.test(label) && label.length < 8 ? "keyword" : "function" })), validFor: /^\w*$/ } : null; };

/**
 * An editor for one file at a time. Each file keeps its own cursor and history.
 * `events`: change(text), run(), state()
 */
export function makeEditor(parent, events) {
  const size = new Compartment(), wrap = new Compartment(), states = new Map();
  let name = null, wrapped = false, letters = 15;
  const sized = () => EditorView.theme({ "&": { fontSize: `${letters}px` } });
  const extensions = (file) => {
    const kind = languageOf(file), language = languages[kind]?.();
    return [
      lineNumbers(), highlightActiveLineGutter(), foldGutter(), lintGutter(), history(), drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(), rectangularSelection(), highlightActiveLine(), highlightSelectionMatches(), search({ top: true }),
      EditorState.allowMultipleSelections.of(true), EditorState.tabSize.of(4), indentUnit.of("    "), syntaxHighlighting(LOOK), size.of(sized()), wrap.of(wrapped ? EditorView.lineWrapping : []), ...(language ? [language] : []),
      autocompletion(kind === "c" || kind === "h" ? { override: [cWords, completeAnyWord], activateOnTypingDelay: 200 } : { activateOnTypingDelay: 200 }),
      keymap.of([{ key: "Mod-Enter", run: () => { events.run(); return true; } }, { key: "F5", run: () => { events.run(); return true; } }, { key: "Mod-s", run: () => true }, ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
      EditorView.contentAttributes.of({ autocapitalize: "off", autocorrect: "off", spellcheck: "false", "aria-label": "Code" }),
      EditorView.updateListener.of((u) => { if (u.docChanged) events.change(u.state.doc.toString()); if (u.docChanged || u.selectionSet || u.focusChanged) events.state?.(); }),
    ];
  };
  const view = new EditorView({ parent, state: EditorState.create({ doc: "" }) });
  return {
    view,
    show(file, text) {
      if (name !== null) states.set(name, view.state);
      name = file;
      const kept = states.get(file);
      view.setState(kept && kept.doc.toString() === text ? kept : EditorState.create({ doc: text, extensions: extensions(file) }));
      view.dispatch({ effects: [size.reconfigure(sized()), wrap.reconfigure(wrapped ? EditorView.lineWrapping : [])] });
    },
    forget: (file) => states.delete(file), clear: () => { states.clear(); name = null; },
    set: (text) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }),
    /** Letters from the row of keys. A pair is put around what is chosen. */
    type(text, close = "") {
      view.dispatch(view.state.changeByRange((r) => ({ changes: [{ from: r.from, insert: text }, { from: r.to, insert: close }], range: EditorSelection.range(r.from + text.length, r.to + text.length) })), { scrollIntoView: true, userEvent: "input.type" });
      view.focus();
    },
    move(by) { const at = view.state.selection.main.head, to = Math.max(0, Math.min(view.state.doc.length, at + by)); view.dispatch({ selection: { anchor: to }, scrollIntoView: true }); view.focus(); },
    indent: () => { indentMore(view); view.focus(); }, outdent: () => { indentLess(view); view.focus(); }, comment: () => { toggleComment(view); view.focus(); }, find: () => openSearchPanel(view), undo: () => undo(view), redo: () => redo(view), focus: () => view.focus(),
    get can() { return { undo: undoDepth(view.state) > 0, redo: redoDepth(view.state) > 0 }; }, get chosen() { const { from, to } = view.state.selection.main; return from === to ? "" : view.state.sliceDoc(from, to); },
    get place() { const at = view.state.selection.main.head, line = view.state.doc.lineAt(at); return { line: line.number, column: at - line.from + 1 }; },
    goTo(line, column = 1) { const l = view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, line))), at = Math.min(l.to, l.from + column - 1); view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) }); view.focus(); },
    /** Marks lines: [{ line, column, message, severity }] */
    mark(list) { const { doc } = view.state; view.dispatch(setDiagnostics(view.state, list.filter((d) => d.line >= 1 && d.line <= doc.lines).map(({ line, column = 1, message, severity = "error" }) => { const l = doc.line(line), from = Math.min(l.to, l.from + column - 1), word = l.text.slice(from - l.from).match(/^\w+/)?.[0].length || 1; return { from, to: Math.min(l.to, from + word), message, severity }; }))); },
    letters(n) { letters = n; view.dispatch({ effects: size.reconfigure(sized()) }); }, wrap(on) { wrapped = on; view.dispatch({ effects: wrap.reconfigure(on ? EditorView.lineWrapping : []) }); },
    destroy: () => view.destroy(),
  };
}

/** Code as lines of [text, kind] pieces, for pictures of it. */
export function colored(text, file) {
  const language = languages[languageOf(file)]?.(), lines = [[]], put = (part, kind) => part.split("\n").forEach((piece, i) => { if (i) lines.push([]); if (piece) lines[lines.length - 1].push([piece, kind]); });
  if (!language) { put(text, ""); return lines; }
  let at = 0;
  highlightTree(language.language.parser.parse(text), LOOK, (from, to, cls) => { if (from > at) put(text.slice(at, from), ""); put(text.slice(from, to), cls.replace("hl-", "")); at = to; });
  put(text.slice(at), "");
  return lines;
}
