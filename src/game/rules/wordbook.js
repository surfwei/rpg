/** Reject control characters, broken UTF-8 and invisible directional overrides in menu text. */
const unsafeText = /[\p{Cc}\p{Cf}\p{Cs}\uFFFD]/u;

/** @param {string} name Display name, never used as a file path. */
export function validBookName(name) {
  return typeof name === "string" && name.length > 0 && name.length <= 48 && !unsafeText.test(name);
}

/**
 * Normalize imports before committing anything. Both directions must be unambiguous:
 * each English prompt has one answer and each Chinese prompt has one spelling.
 * @param {Array<[string,string]>} pairs
 */
export function dictionary(pairs) {
  /** No inherited keys, including for English words such as constructor. */
  const entries = Object.create(null);
  /** Already used spelling prompts. */
  const seen = new Set();
  for (
    /** Import record position, excluding an optional header. */ let i = 0;
    i < pairs.length;
    i++
  ) {
    /** English key and Chinese display string supplied by this row. */
    const [raw, translation] = pairs[i];
    /** Case and outer whitespace are ignored in camp spelling. */
    const word = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    /** Preserve punctuation and spaces inside the meaning. */
    const meaning = typeof translation === "string" ? translation.trim() : "";
    if (word.length > 40 || !/^[a-z]+(?:['-][a-z]+)*$/.test(word))
      throw new Error(`第 ${i + 1} 条英文单词无效。请用 1–40 个英文字母，可含连字符或撇号。`);
    if (!meaning || meaning.length > 80 || unsafeText.test(meaning))
      throw new Error(`第 ${i + 1} 条释义无效。请填写 1–80 个字符。`);
    if (Object.hasOwn(entries, word)) throw new Error(`单词重复：${word}。`);
    if (seen.has(meaning)) throw new Error(`释义重复：${meaning}。每个释义须对应一个单词。`);
    entries[word] = meaning;
    seen.add(meaning);
  }
  if (seen.size < 4) throw new Error("四选一答题至少需要 4 个不同的单词和释义。");
  return entries;
}

/** @param {string} text A JSON dictionary or an array of word/meaning records. */
function jsonPairs(text) {
  /** Unknown until the import schema has been checked. */
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("无法解析 JSON，请检查引号、逗号和括号。");
  }
  if (Array.isArray(data)) return data.map((item) => [item?.word, item?.meaning]);
  if (!data || typeof data !== "object") throw new Error("JSON 词库应为对象或单词数组。");
  return Object.entries(data);
}

/** @param {string} field A single-line CSV value; doubled quotes represent a literal quote. */
function unquote(field) {
  return field.startsWith('"') ? field.slice(1, -1).replaceAll('""', '"') : field;
}

/** @param {string} text @param {boolean} csv CSV requires exactly two fields per record. */
function textPairs(text, csv) {
  /** Blank lines do not count as entries. */
  const pairs = [];
  for (/** Physical line with optional surrounding whitespace. */ const raw of text.split(
    /\r\n?|\n/,
  )) {
    /** Trim before recognizing delimiters or an optional header. */
    const line = raw.trim();
    if (!line) continue;
    if (line.length > 512) throw new Error(`第 ${pairs.length + 1} 条过长，请检查换行。`);
    /** Quoted CSV fields may contain commas; TXT also accepts spaces and tabs. */
    const match = csv
      ? /^("(?:[^"]|"")*"|[^",]*),\s*("(?:[^"]|"")*"|[^",]*)$/.exec(line)
      : /^([^,\s]+)(?:\s*,\s*|\s+)(.+)$/.exec(line);
    if (!match) throw new Error(`第 ${pairs.length + 1} 条格式错误。请每行填写「英文,中文」。`);
    /** Normalized column names or vocabulary entry. */
    const word = csv ? unquote(match[1]) : match[1];
    /** TXT meanings may include punctuation without quoting. */
    const meaning = csv ? unquote(match[2]) : match[2];
    if (
      !pairs.length &&
      word.trim().toLowerCase() === "word" &&
      meaning.trim().toLowerCase() === "meaning"
    )
      continue;
    pairs.push([word, meaning]);
  }
  return pairs;
}

/** @param {string} filename @param {string} text Entire UTF-8 file, before any profile mutation. */
export function parseBook(filename, text) {
  if (text.length > 524288 || new TextEncoder().encode(text).length > 524288)
    throw new Error("词库文件不能超过 512 KiB。");
  /** Ignore directories from terminal input and support upper-case extensions. */
  const match = /^(.*)\.(json|csv|txt)$/i.exec(filename.split(/[\\/]/).pop());
  if (!match) throw new Error("请使用 .json、.csv 或 .txt 词库文件。");
  /** Derive a stable name without retaining the original path. */
  const name = match[1].trim();
  if (!validBookName(name)) throw new Error("请使用 1–48 个字符的词库文件名。");
  /** Trimming removes a UTF-8 BOM and trailing blank lines. */
  const content = text.trim();
  /** Pick one parser; malformed JSON must not fall back to plain text. */
  const format = match[2].toLowerCase();
  return {
    name,
    entries: dictionary(
      format === "json" ? jsonPairs(content) : textPairs(content, format === "csv"),
    ),
  };
}
