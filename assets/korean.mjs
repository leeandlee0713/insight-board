// Use for generated prose only; quoted source headlines remain verbatim.
export function particle(word, pair = "을/를") {
  const last =
    String(word)
      .replace(/[\s'"‘’“”()\[\].,!?]+$/gu, "")
      .at(-1) || "";
  const code = last.charCodeAt(0);
  const consonant =
    code >= 0xac00 && code <= 0xd7a3
      ? (code - 0xac00) % 28 !== 0
      : /[013678LMNRlmnr]/.test(last);
  const [withFinal, withoutFinal] = pair.split("/");
  return consonant ? withFinal : withoutFinal;
}
export const withParticle = (word, pair) => word + particle(word, pair);
export function fixKoreanParticles(value) {
  return String(value).replace(
    /(['‘“"])([^'‘’“”"\n]+)(['’”"])(을|를|이|가)(?=\s|[.,!?]|$)/gu,
    (_, open, word, close, p) =>
      `${open}${word}${close}${particle(word, /[을를]/.test(p) ? "을/를" : "이/가")}`,
  );
}
