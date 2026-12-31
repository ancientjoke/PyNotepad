// What the Android app around this page can do. In a browser, plain web features
// take over, so everything except handwriting recognition also works there.

const native = window.NppShell;
const replies = new Map();
let counter = 0;

export const isApp = Boolean(native);
export const canRecognize = () => Boolean(native?.canRecognize?.());

/** Called by the app when it has an answer. */
window.nppReply = (id, ok, value) => {
  const reply = replies.get(id);
  replies.delete(id);
  if (ok) reply?.resolve(value);
  else reply?.reject(new Error(value));
};

function ask(method, ...args) {
  return new Promise((resolve, reject) => {
    const id = String(++counter);
    replies.set(id, { resolve, reject });
    native[method](id, ...args);
  });
}

/** Strokes are [[x, y], ...] lists of one line of writing. Returns texts, the most likely one first. */
export const recognizeLine = async (language, strokes, height) => JSON.parse(await ask("recognize", language, JSON.stringify(strokes), height));
export const languageReady = (language) => ask("languageReady", language);
export const downloadLanguage = (language) => ask("downloadLanguage", language);
export const languages = () => (native?.languages ? JSON.parse(native.languages()) : []);

function base64(bytes) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** Collects a file piece by piece, then saves or shares it. */
export class FileWriter {
  constructor(name, type) {
    this.name = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim().slice(0, 120) || "file";
    this.type = type;
    this.parts = [];
    if (native) this.token = native.beginFile(this.name);
  }

  write(bytes) {
    if (!native) this.parts.push(bytes.slice());
    else for (let i = 0; i < bytes.length; i += 0x60000) native.writeFile(this.token, base64(bytes.subarray(i, i + 0x60000)));
  }

  /** `how` is "save" or "share". Resolves to false if the user changed their mind. */
  async finish(how = "save") {
    if (native) return (await ask("finishFile", this.token, this.type, how)) === "done";
    const blob = new Blob(this.parts, { type: this.type });
    const file = new File([blob], this.name, { type: this.type });
    if (how === "share" && navigator.canShare?.({ files: [file] })) {
      return navigator.share({ files: [file] }).then(() => true, () => false);
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = this.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    return true;
  }

  cancel() {
    this.parts = [];
    if (native) native.cancelFile(this.token);
  }
}

export function copyText(text) {
  if (native) native.copyText(text);
  else navigator.clipboard?.writeText(text).catch(() => {});
}

/** What was copied in other apps: { text } or { file }, with the time if it is known, or null. */
export async function readClipboard() {
  if (native?.readClipboard) {
    const { text, data, type, at } = JSON.parse(await ask("readClipboard"));
    if (data) return { file: new File([await (await fetch(`data:${type};base64,${data}`)).blob()], "Picture", { type }), at };
    return text ? { text, at } : null;
  }
  for (const item of (await navigator.clipboard?.read?.().catch(() => [])) || []) {
    const type = item.types.find((t) => t.startsWith("image/"));
    if (type) return { file: new File([await item.getType(type)], "Picture", { type }) };
  }
  const text = await navigator.clipboard?.readText?.().catch(() => "");
  return text ? { text } : null;
}

export async function shareText(title, text) {
  if (native) native.shareText(title, text);
  else if (navigator.share) await navigator.share({ title, text }).catch(() => {});
  else copyText(text);
}

/** Android can draw the line under the pen by itself, several pictures sooner than the page. */
export const nativePen = {
  there: Boolean(native?.penStyle),
  style: (style) => native.penStyle(JSON.stringify(style)),
  done: () => native.penDone(),
  stop: () => native.penStop(),
};
/** The screen does not turn itself off. */
export const keepAwake = (on) => native?.keepAwake?.(Boolean(on));
export const canStayAwake = Boolean(native?.keepAwake);
/** The highest refresh rate of the screen. */
export const quickScreen = (on) => native?.quickScreen?.(Boolean(on));
export const canBeQuick = Boolean(native?.quickScreen);
/** Whether Android shows its pointer below a pen that hovers. */
export const penPointer = (shown) => native?.penPointer?.(Boolean(shown));

/** The bars of the system get the same color as the app. */
export const shellTheme = (light) => native?.setLight?.(light);

export function openWeb(address) {
  if (native) native.openWeb(address);
  else window.open(address, "_blank", "noopener");
}

/** Files that were opened with this app from somewhere else. */
export async function incomingFiles() {
  if (!native) return [];
  const files = [];
  for (const { url, name, type } of JSON.parse(native.takeIncoming())) {
    const response = await fetch(url);
    if (response.ok) files.push(new File([await response.blob()], name, { type }));
  }
  return files;
}
