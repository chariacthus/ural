/*
 * Voice input (PLAN.md section 8.5): the browser's own speech recognition,
 * and only when it runs ON THE DEVICE. If that cannot be guaranteed there is
 * no microphone button at all. Speech is never sent to a server.
 *
 * Three rules make that hold:
 *   1. Only the unprefixed `SpeechRecognition` is used, and only if it has
 *      `processLocally` and the static `available` and `install`. Browsers
 *      without them (Safari, older Chrome) would recognise on a server.
 *   2. A session starts only after the browser said on-device recognition is
 *      available for the person's language, and `processLocally` is always
 *      true: the browser then fails instead of falling back to a server.
 *   3. `lang` is always set.
 *
 * Browser only: import from a "use client" component.
 */

export type SpeechAvailability = "unavailable" | "downloadable" | "downloading" | "available";

export type SpeechErrorCode =
  | "no-speech"
  | "aborted"
  | "audio-capture"
  | "network"
  | "not-allowed"
  | "service-not-allowed"
  | "language-not-supported"
  | "phrases-not-supported";

/* TypeScript's DOM types do not include this API yet, so the parts used are declared here. */
interface SpeechOptions {
  langs: string[];
  processLocally?: boolean;
}
interface ResultEvent extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultList;
}
interface ErrorEvent extends Event {
  readonly error: SpeechErrorCode;
}
interface Recognizer extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally: boolean;
  start(): void;
  stop(): void;
  abort(): void;
}
interface RecognizerConstructor {
  new (): Recognizer;
  readonly prototype: Recognizer;
  available?: (options: SpeechOptions) => Promise<SpeechAvailability>;
  install?: (options: SpeechOptions) => Promise<boolean>;
}
type OnDeviceConstructor = RecognizerConstructor &
  Required<Pick<RecognizerConstructor, "available" | "install">>;

/** Null means this browser cannot guarantee on-device recognition: show no microphone. */
function onDeviceRecognizer(): OnDeviceConstructor | null {
  if (typeof window === "undefined" || !window.isSecureContext) return null;
  // A browser driven by automation has no speech service, and headless
  // Chromium crashes the page when asked about one. Nobody dictates there.
  if (navigator.webdriver) return null;
  const found = (globalThis as unknown as { SpeechRecognition?: RecognizerConstructor })
    .SpeechRecognition;
  if (typeof found !== "function" || !("processLocally" in found.prototype)) return null;
  if (typeof found.available !== "function" || typeof found.install !== "function") return null;
  return found as OnDeviceConstructor;
}

export type VoiceState =
  /** No microphone button. */
  | { kind: "hidden" }
  /** Microphone shown; the first click downloads the language pack to the device. */
  | { kind: "installable"; lang: string }
  /** Microphone shown; a click starts dictation. */
  | { kind: "ready"; lang: string };

/**
 * Whether on-device recognition exists for the person's language. Only that
 * language is tried: transcribing Danish with an English model is useless.
 */
export async function probeVoice(lang: string): Promise<VoiceState> {
  const recognizer = onDeviceRecognizer();
  if (!recognizer || !lang) return { kind: "hidden" };
  try {
    const status = await recognizer.available({ langs: [lang], processLocally: true });
    if (status === "available") return { kind: "ready", lang };
    if (status === "downloadable" || status === "downloading") return { kind: "installable", lang };
  } catch {
    // Treated as unavailable.
  }
  return { kind: "hidden" };
}

/** Downloads the language pack. Must be the first thing a click handler awaits. */
export async function installVoice(lang: string): Promise<boolean> {
  const recognizer = onDeviceRecognizer();
  if (!recognizer) return false;
  try {
    return await recognizer.install({ langs: [lang], processLocally: true });
  } catch {
    return false;
  }
}

export type VoiceHandlers = {
  /** The words heard so far that may still change. */
  onInterim: (text: string) => void;
  /** Words that are settled: add them to the message. */
  onFinal: (text: string) => void;
  /** Called exactly once when listening stops. */
  onEnd: (error?: SpeechErrorCode) => void;
};

export type VoiceSession = { stop: () => void; abort: () => void };

/** The only place a session starts. Null if on-device recognition cannot be guaranteed. */
export function startVoice(lang: string, handlers: VoiceHandlers): VoiceSession | null {
  const recognizer = onDeviceRecognizer();
  if (!recognizer) return null;

  const session = new recognizer();
  session.processLocally = true;
  if (session.processLocally !== true) return null; // never start something that could reach a server
  session.lang = lang;
  session.continuous = true;
  session.interimResults = true;
  session.maxAlternatives = 1;

  let started = false;
  let done = false;
  let lastError: SpeechErrorCode | undefined;
  const finish = () => {
    if (done) return;
    done = true;
    handlers.onEnd(lastError);
  };

  session.addEventListener("start", () => {
    started = true;
  });
  session.addEventListener("result", (event) => {
    const { resultIndex, results } = event as ResultEvent;
    let settled = "";
    let interim = "";
    for (let index = resultIndex; index < results.length; index++) {
      const result = results[index];
      if (result.isFinal) settled += result[0].transcript;
      else interim += result[0].transcript;
    }
    if (settled) handlers.onFinal(settled);
    handlers.onInterim(interim);
  });
  session.addEventListener("error", (event) => {
    lastError = (event as ErrorEvent).error;
    // Chrome sends no "end" after a failure that happens before the start.
    if (!started) finish();
  });
  session.addEventListener("end", finish);

  try {
    session.start();
  } catch {
    lastError = "service-not-allowed";
    finish();
    return null;
  }
  return { stop: () => session.stop(), abort: () => session.abort() };
}
