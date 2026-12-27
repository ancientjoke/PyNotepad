// Code documents: write, paste, import and run Python and C.
import assert from "node:assert/strict";
import { launch, line } from "../helpers.mjs";

const done = async (t) => { assert.deepEqual(t.errors, []); await t.close(); };
async function start(kind, options = {}) {
  const t = await launch({ width: 1280, height: 800, pinned: false, ...options });
  t.page.setDefaultTimeout(9000);
  t.state_ = (name) => t.page.waitForFunction((s) => npp.coder.runner.state === s, name, { timeout: 40000 });
  t.output = () => t.page.evaluate(() => { document.querySelector(".console").dispatchEvent(new Event("x")); return npp.coder.runner.output.map(([text, k]) => (k === "plot" ? "[plot]" : text)).join(""); });
  t.write = (text) => t.page.evaluate((s) => npp.coder.editor.set(s), text);
  t.run = async (state = "done") => { await t.click("Run"); await t.state_(state); };
  t.enter = async (text, state = "done") => { await t.page.locator(".console-input input").fill(text); await t.page.keyboard.press("Enter"); await t.wait(30); await t.state_(state); };
  t.problems = () => t.page.evaluate(() => npp.coder.runner.problems.map((p) => [p.file, p.line, p.severity, p.message]));
  t.files = () => t.page.evaluate(() => npp.coder.code.files.map((f) => f.name));
  if (kind) {
    await t.click("New");
    await t.page.locator(".popover button", { hasText: "Code..." }).click();
    await t.page.locator(".code-ways button", { hasText: kind }).first().click();
    await t.page.waitForSelector(".cm-content");
    await t.wait(150);
  }
  return t;
}

export async function python_runs_with_input_and_errors() {
  const t = await start("Python");
  await t.run("waiting");
  assert.equal(await t.output(), "What is your name? ");
  await t.enter("Ada");
  assert.equal(await t.output(), "What is your name? Ada\nHello Ada!\n");
  // Several questions, a loop until the input ends, and what was typed before stays
  await t.write("total = 0\nwhile True:\n    try:\n        total += float(input('> '))\n    except EOFError:\n        break\nprint('sum', total)\n");
  await t.run("waiting");
  await t.enter("1.5", "waiting");
  await t.enter("2.5", "waiting");
  await t.click("End");
  await t.state_("done");
  assert.equal(await t.output(), "> 1.5\n> 2.5\n> sum 4.0\n");
  // An error leads to its line
  await t.write("def half(x):\n    return x / 0\n\nprint('before')\nhalf(3)\n");
  await t.run();
  assert.match(await t.output(), /^before\nTraceback[\s\S]*line 5[\s\S]*line 2, in half[\s\S]*ZeroDivisionError: division by zero\n$/);
  assert.ok(!/pyodide|_base/.test(await t.output()), "only lines of one's own code");
  await t.click("Go to line 2");
  assert.equal(await t.page.evaluate(() => npp.coder.editor.place.line), 2);
  await t.write("for i in range(3)\n    print(i)\n");
  await t.run();
  assert.match(await t.output(), /SyntaxError: expected ':'/);
  // Files of one's own, and files that the program writes
  await t.page.evaluate(() => npp.coder.add("tools.py", "def twice(x):\n    return 2 * x\n", false));
  await t.write("from tools import twice\nwith open('result.txt', 'w') as f:\n    f.write(str(twice(21)))\nprint(open('result.txt').read())\n");
  await t.run();
  assert.equal(await t.output(), "42\n");
  assert.deepEqual(await t.files(), ["main.py", "tools.py", "result.txt"]);
  await done(t);
}

export async function numpy_and_graphs() {
  const t = await start("Euler's method");
  await t.run();
  assert.equal(await t.output(), "[plot]");
  assert.equal(await t.page.evaluate(() => npp.coder.runner.output[0][0].lines.length), 3);
  assert.equal(await t.page.locator(".console canvas.plot").count(), 1);
  await t.write("import numpy as np\nA = np.array([[2., 1], [1, 3]])\nprint(np.linalg.solve(A, [3, 5]))\nprint(np.round(np.fft.fft([1, 0, 0, 0]).real, 3))\n");
  await t.run();
  assert.equal(await t.output(), "[0.8 1.4]\n[1. 1. 1. 1.]\n");
  await done(t);
}

export async function c_is_translated_and_runs() {
  const t = await start("main.c");
  await t.run("waiting");
  assert.equal(await t.output(), "How many? ");
  await t.enter("3");
  assert.equal(await t.output(), "How many? 3\n1 squared is 1\n2 squared is 4\n3 squared is 9\n");
  // Several files with a header, files on the disk, the code at the end
  await t.page.evaluate(() => { npp.coder.add("stack.h", "#ifndef STACK_H\n#define STACK_H\nvoid push(int v);\nint pop(void);\n#endif\n", false); npp.coder.add("stack.c", "#include \"stack.h\"\nstatic int data[8], n;\nvoid push(int v) { data[n++] = v; }\nint pop(void) { return data[--n]; }\n", false); });
  await t.write("#include <stdio.h>\n#include <math.h>\n#include <string.h>\n#include \"stack.h\"\nint main(void) {\n    push(4); push(9);\n    printf(\"%d %.3f\\n\", pop(), sqrt(pop()));\n    FILE *f = fopen(\"out.txt\", \"w\"); fprintf(f, \"%s\", \"written\"); fclose(f);\n    char s[20]; f = fopen(\"out.txt\", \"r\"); fgets(s, 20, f); fclose(f);\n    printf(\"%zu\\n\", strlen(s));\n    return 7;\n}\n");
  await t.run();
  assert.equal(await t.output(), "9 2.000\n7\n");
  assert.equal(await t.page.evaluate(() => npp.coder.runner.code), 7);
  assert.ok((await t.files()).includes("out.txt"));
  // Errors and warnings with their places
  await t.write("#include <stdio.h>\nint main(void) {\n    int x = 5;\n    print(\"%d\", x);\n    return 0;\n}\n");
  await t.run();
  const [[file, at, severity, message]] = await t.problems();
  assert.deepEqual([file, at, severity], ["main.c", 4, "error"]);
  assert.match(message, /undeclared function 'print' \(did you mean 'printf'\?\)/);
  assert.equal(await t.page.evaluate(() => npp.coder.editor.place.line), 4);
  await t.write("int half(int);\nint main(void) { return half(2); }\n");
  await t.run();
  assert.match((await t.problems())[0][3], /half is used but not defined/);
  await done(t);
}

export async function programs_can_be_stopped_and_may_crash() {
  const t = await start("main.c");
  await t.write("#include <stdio.h>\nint main(void) { printf(\"on\\n\"); while (1); }\n");
  await t.click("Run");
  await t.page.waitForFunction(() => npp.coder.runner.output.length > 0, null, { timeout: 30000 });
  await t.click("Stop");
  await t.state_("done");
  assert.equal(await t.page.evaluate(() => npp.coder.runner.stopped), true);
  assert.equal(await t.output(), "on\n");
  for (const [body, wanted] of [["int z = 0; return 5 / z;", /divided a whole number by zero|not define/], ["int *p = (int *)0x7fffffff; return *p;", /memory that does not belong/], ["while (1) puts(\"again\");", /wrote too much/], ["return main();", /./]]) {
    await t.write(`#include <stdio.h>\n#include <stdlib.h>\nint f(int n) { return n < 0 ? 0 : f(n + 1) + 1; }\nint main(void) { volatile int one = 1; ${body.replace("5 / z", "one / z").replace("int z", "volatile int z").replace("return main();", "return f(one);")} }\n`);
    await t.run();
    assert.match(await t.page.evaluate(() => npp.coder.runner.trouble || `code ${npp.coder.runner.code}`), wanted, body);
  }
  // Afterwards everything still works
  await t.write("#include <stdio.h>\nint main(void) { puts(\"well\"); return 0; }\n");
  await t.run();
  assert.equal(await t.output(), "well\n");
  await done(t);
}

export async function code_is_kept_beside_a_whiteboard_and_put_on_it() {
  const t = await start("Python");
  await t.page.locator(".cm-content").click();
  await t.page.keyboard.press("Control+End");
  await t.page.keyboard.type("x = 1");
  // From the code to a whiteboard next to it, and both at once
  await t.click("Add a Note Beside It");
  await t.click("New Whiteboard");
  await t.wait(300);
  assert.equal(await t.page.evaluate(() => [npp.workspace.root.hidden, npp.coder.shown].join()), "false,false");
  await t.pen(line(300, 300, 500, 340));
  await t.click("Switch to Code");
  await t.page.waitForSelector(".cm-content");
  assert.match(await t.page.evaluate(() => npp.coder.file.text), /x = 1$/);
  await t.click("A Whiteboard Beside It");
  await t.wait(400);
  const [a, b] = await t.page.evaluate(() => [npp.workspace.root, npp.coder.root].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; }));
  assert.deepEqual([a, b], [[0, 640], [640, 1280]]);
  await t.pen(line(200, 400, 400, 440));
  assert.equal((await t.state()).items.length, 2);
  // Letters typed into the code are no shortcuts of the whiteboard
  const tool = await t.page.evaluate(() => npp.workspace.editor.tool);
  await t.page.locator(".cm-content").click();
  await t.page.keyboard.type("mehl");
  assert.equal(await t.page.evaluate(() => npp.workspace.editor.tool), tool);
  await t.page.keyboard.press("Control+z");
  assert.equal((await t.state()).items.length, 2);
  await t.click("Close This Side");
  await t.wait(200);
  assert.equal(await t.page.evaluate(() => npp.workspace.editor.width), 1280);
  // Colored code on the whiteboard
  await t.click("Switch to Code");
  await t.wait(300);
  await t.click("More");
  await t.page.locator(".popover button", { hasText: "Put on a Whiteboard" }).click();
  await t.page.locator(".dialog .entry", { hasText: "Whiteboard" }).first().click();
  await t.page.locator(".toast button", { hasText: "Open" }).click();
  await t.wait(500);
  const item = (await t.state()).items.find((i) => i.own?.t);
  assert.ok(item && item.words.includes("Hello") && new Set(item.own.t.map((x) => x[6])).size > 3);
  // Everything is there again after a restart, and can be found
  await t.page.evaluate(() => npp.saveAll());
  await t.page.reload();
  await t.page.waitForSelector(".card");
  await t.wait(500);
  assert.ok(await t.page.locator(".card", { hasText: "Code" }).locator("img").count(), "a picture of the code");
  await t.page.locator(".search input").fill("What is your name");
  await t.wait(200);
  assert.ok((await t.page.locator(".card").allTextContents()).some((s) => s.startsWith("Code")));
  await done(t);
}

export async function code_is_imported_and_pasted() {
  const t = await start(null);
  const names = await t.page.evaluate(async () => { const f = (n, s) => new File([s], n, { type: "text/plain" }); await npp.take([f("main.c", "#include \"a.h\"\r\nint main(void) { return A; }\r\n"), f("a.h", "#define A 5\n")]); return npp.coder.code.files.map((x) => [x.name, x.text.includes("\r")]); });
  assert.deepEqual(names, [["main.c", false], ["a.h", false]]);
  await t.page.waitForSelector(".cm-content");
  await t.run();
  assert.equal(await t.page.evaluate(() => npp.coder.runner.code), 5);
  await t.click("Add a File");
  await t.click("Paste as a New File");
  await t.page.locator(".dialog textarea").fill("def f(x):\n    return x\nprint(f(3))");
  await t.click("Use It");
  assert.deepEqual(await t.files(), ["main.c", "a.h", "pasted.py"]);
  await t.run();
  assert.equal(await t.output(), "3\n");
  // Rename and delete, with a way back
  await t.page.locator(".file-tab.on").click();
  await t.click("Rename...");
  await t.page.locator(".dialog input").fill("three.py");
  await t.page.keyboard.press("Enter");
  assert.deepEqual(await t.files(), ["main.c", "a.h", "three.py"]);
  await t.page.locator(".file-tab.on").click();
  await t.page.locator(".popover button", { hasText: "Delete" }).click();
  assert.deepEqual(await t.files(), ["main.c", "a.h"]);
  await t.page.locator(".toast button", { hasText: "Undo" }).click();
  assert.deepEqual(await t.files(), ["main.c", "a.h", "three.py"]);
  await done(t);
}
