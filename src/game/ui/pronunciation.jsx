import React, { useState } from "react";
import { Button } from "@carbon/react";
import { phonetic } from "../rules/phonetics.js";
import { Toast } from "./presentation.jsx";

/** @type {SpeechSynthesisUtterance | null} Keep the active request alive and ignore late callbacks. */
let active = null;

/**
 * Speak only the English word, never the surrounding question or Chinese meaning.
 * @param {string} word
 * @param {() => void} [onPlayed] Mark a completed playback, not a queued request.
 */
export function pronounce(word, onPlayed) {
  /** Some browsers expose no speech service at all. */
  const speech = window.speechSynthesis;
  if (!speech || !window.SpeechSynthesisUtterance) {
    Toast.show("此浏览器不支持发音，请使用支持语音合成的浏览器。", "error");
    return;
  }
  if (active) {
    active = null;
    speech.cancel();
  }
  /** Prefer installed English voices. The list may still be loading on the first click. */
  const voices = speech.getVoices();
  /** Let the browser resolve en-US by language if no local English voice is listed. */
  const voice =
    voices.find((item) => item.localService && /^en[-_]US$/i.test(item.lang)) ??
    voices.find((item) => item.localService && /^en(?:[-_]|$)/i.test(item.lang));
  /** A new utterance is required for every replay, even for the same word. */
  const request = new SpeechSynthesisUtterance(word);
  request.lang = voice?.lang ?? "en-US";
  if (voice) request.voice = voice;
  request.rate = 0.85;
  request.onend = () => {
    if (active !== request) return;
    active = null;
    onPlayed?.();
  };
  request.onerror = (event) => {
    if (active !== request) return;
    active = null;
    if (event.error !== "canceled" && event.error !== "interrupted")
      Toast.show("发音失败，请检查系统英语语音包和浏览器音频权限。", "error");
  };
  active = request;
  speech.speak(request);
}

/** @param {{word: string}} props Show IPA separately from the spelling sent to the speech engine. */
export function Phonetic({ word }) {
  /** An imported word may have no dictionary match. */
  const ipa = phonetic(word);
  return ipa ? (
    <span lang="en-fonipa" className="text-sm font-normal max-w-full [overflow-wrap:anywhere]">
      {ipa}
    </span>
  ) : null;
}

/** @param {{word: string}} props A separate action that never submits an answer. */
export function PronounceButton({ word }) {
  /** Only show replay after the speech engine has finished this word. */
  const [played, setPlayed] = useState(false);
  /** Keep the accessible action in sync with the visible label. */
  const label = played ? "重播" : "发音";
  return (
    <Button
      type="button"
      kind="ghost"
      size="sm"
      className="flex-none"
      aria-label={`${label} ${word}`}
      aria-keyshortcuts="P"
      title="按 p 听发音"
      onClick={() => pronounce(word, () => setPlayed(true))}
    >
      {label} <kbd className="ml-6px">P</kbd>
    </Button>
  );
}
