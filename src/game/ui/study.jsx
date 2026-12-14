import React, { useLayoutEffect, useRef, useState } from "react";
import { Button, Checkbox, Select, SelectItem } from "@carbon/react";
import { Study } from "../rules/system.js";
import { Toast } from "./presentation.jsx";
import { Phonetic, PronounceButton } from "./pronunciation.jsx";

/** Keep the title screen and the manager's current selection identical. */
export function CurrentBook() {
  /** The selected book belongs to the learner, not to the current adventure. */
  const { name, count } = Study.current;
  return `当前词库：${name}（${count} 词）`;
}

/** @param {{onDone: () => void}} props Return to the library after switching. */
function BookPicker({ onDone }) {
  /** Leave the original book selected if the profile cannot be updated. */
  const [error, setError] = useState("");
  /** Names are unique across built-in and imported books. */
  const current = Study.current.name;
  /** @param {string} name The player explicitly chose this book. */
  function select(name) {
    try {
      Study.select(name);
    } catch (cause) {
      setError(cause.message);
      return;
    }
    onDone();
    Toast.show(`已切换至「${name}」。`, "success");
  }
  return (
    <>
      <p className="text-ink-soft">切换后，战斗和营地复习都会使用所选词库。各词库分别记录进度。</p>
      <ul role="list" className="grid gap-8px">
        {Study.books.map(({ name, count }) => (
          <li key={name} className="slot flex items-center justify-between gap-12px p-12px">
            <span className="min-w-0">
              <b>{name}</b>（{count} 词）
            </span>
            {name === current ? (
              <strong className="text-gold-bright flex-none">使用中</strong>
            ) : (
              <Button
                kind="secondary"
                size="md"
                className="btn flex-none"
                aria-label={`切换至${name}`}
                onClick={() => select(name)}
              >
                切换
              </Button>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** @param {{onDone: () => void}} props Return to the library only after a valid import. */
function BookImport({ onDone }) {
  /** The native picker is local to this invocation, separate from campaign imports. */
  const input = useRef(null);
  /** Prevent a second choice while the browser reads the first file. */
  const [reading, setReading] = useState(false);
  /** Report errors beside the picker so the same file can be corrected and retried. */
  const [error, setError] = useState("");
  /** @param {React.ChangeEvent<HTMLInputElement>} event A local file, never a server path. */
  async function importBook(event) {
    /** Capture the file before clearing the input to allow selecting the same name again. */
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (file.size > 512 * 1024) {
      setError("文件过大，请选择不超过 512 KiB 的词库。");
      return;
    }
    setError("");
    setReading(true);
    /** Reject invalid UTF-8 instead of silently replacing characters in a meaning. */
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      setError("无法读取文件，请确认文件可访问且使用 UTF-8 编码。");
      setReading(false);
      return;
    }
    // Closing the dialog or going back while the picker reads cancels this import.
    if (!input.current) return;
    try {
      Study.importFile(file.name, text);
    } catch (cause) {
      setError(cause.message);
      setReading(false);
      return;
    }
    onDone();
    Toast.show(`已导入并切换至「${Study.current.name}」。`, "success");
  }
  return (
    <>
      <p id="book-import-hint">
        选择 UTF-8 编码的 JSON、CSV 或 TXT 文件（不超过 512 KiB）。导入后自动切换至新词库。
      </p>
      <ul role="list" className="grid gap-8px text-ink-soft">
        <li>文件名去掉扩展名后就是词库名，最多 48 个字符，不能与已有词库重名。</li>
        <li>至少 4 个不同的英文单词，词义不能重复。单词最长 40 个字符，词义最长 80 个字符。</li>
        <li>
          CSV / TXT：每行一组，如 <code>apple,苹果</code>。TXT 也可用制表符或空格分隔。CSV 首行可写{" "}
          <code>word,meaning</code>。
        </li>
        <li>
          JSON：使用对象或数组，例如 <code>{'{"apple":"苹果"}'}</code> 或
          <code>{'[{"word":"apple","meaning":"苹果"}]'}</code>。
        </li>
      </ul>
      <input
        ref={input}
        type="file"
        accept=".json,.csv,.txt"
        aria-label="词库文件"
        hidden
        onChange={importBook}
      />
      <Button
        className="btn justify-self-start"
        aria-describedby={error ? "book-import-hint book-import-error" : "book-import-hint"}
        aria-disabled={reading}
        onClick={reading ? undefined : () => input.current.click()}
      >
        {reading ? "正在读取…" : "选择词库文件"}
      </Button>
      {error && (
        <p id="book-import-error" className="form-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** @param {{onDone: () => void}} props Return to the manager after choosing a group. */
function WordPreview({ onDone }) {
  /** Cache only the preview order until this section closes. */
  const [deck] = useState(() => Study.preview());
  /** Zero-based group index. */
  const [page, setPage] = useState(0);
  /** Preserve the recall mode across group changes. */
  const [visible, setVisible] = useState(true);
  /** Optional practice selection from a previous visit. */
  const [pending, setPending] = useState(() => Study.practiceWords);
  /** Only the current group needs translated rows. */
  const group = deck.group(page);
  /** Opt in to practice, without opening an encounter from a menu. */
  function practice() {
    deck.practice(page);
    onDone();
    Toast.show(`已选 ${group.length} 词，接下来的战斗会优先出题。`, "success");
  }
  /** Cancel only this session's practice priority, not the saved mistake list. */
  function stop() {
    Study.stopPractice();
    setPending([]);
  }
  return (
    <>
      <div className="flex flex-wrap gap-8px items-center justify-between">
        <span role="status" className="text-ink-soft tabular-nums">
          {deck.label} · 第 {page + 1} / {deck.pages} 组
        </span>
        <Button
          kind="secondary"
          size="md"
          className="btn btn-small"
          aria-expanded={visible}
          onClick={() => setVisible(!visible)}
        >
          {visible ? "隐藏中文" : "显示中文"}
        </Button>
      </div>
      <ul role="list" className="grid gap-4px">
        {group.map(({ word, meaning }) => (
          <li
            key={word}
            className="flex flex-wrap items-center gap-x-12px gap-y-4px bg-panel-2 py-4px px-12px"
          >
            <span className="flex flex-col flex-1 basis-9rem min-w-0">
              <b lang="en">{word}</b>
              <Phonetic word={word} />
            </span>
            {visible && <span className="flex-1 basis-12rem min-w-0">{meaning}</span>}
            <PronounceButton word={word} />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-8px">
        {deck.pages > 1 && (
          <>
            <Button
              kind="secondary"
              size="md"
              className="btn btn-small"
              disabled={!page}
              onClick={() => setPage(page - 1)}
            >
              上一组
            </Button>
            <Button
              kind="secondary"
              size="md"
              className="btn btn-small"
              disabled={page + 1 === deck.pages}
              onClick={() => setPage(page + 1)}
            >
              下一组
            </Button>
          </>
        )}
        <Button kind="primary" size="md" className="btn ml-auto" onClick={practice}>
          战斗练这组
        </Button>
      </div>
      <p className="text-ink-soft">
        预习不计成绩。选中一组后，每词答一次即移出练习，切换词库或刷新页面后清空。
      </p>
      {pending.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-8px">
          <span>
            战斗待练：<span lang="en">{pending.join("、")}</span>
          </span>
          <Button kind="ghost" size="md" onClick={stop}>
            取消战斗练习
          </Button>
        </div>
      )}
    </>
  );
}

/** Limit the rendered rows even for a large imported file. */
const pageSize = 10;

/** @param {{mistakesOnly: boolean}} props A read-only snapshot while gameplay is paused. */
function WordList({ mistakesOnly }) {
  /** Read once on entry rather than rebuilding the entire list on every page change. */
  const [entries] = useState(() => Study.entries(mistakesOnly));
  /** Page numbers are one-based to match the announced position. */
  const [page, setPage] = useState(1);
  /** Number of pages in this particular list, not necessarily in the full book. */
  const pages = Math.ceil(entries.length / pageSize);
  /** First included index on the current page. */
  const start = (page - 1) * pageSize;
  return (
    <>
      {mistakesOnly && (
        <p className="text-ink-soft">
          {entries.length ? `待复习：${entries.length} 词。` : "当前词库暂无错词。"}
          战斗中答错的单词会记入错词本，在「营地复习」拼对后移除。
        </p>
      )}
      {pages > 1 && (
        <nav aria-label="单词分页" className="flex flex-wrap gap-8px items-center justify-between">
          <Button
            kind="secondary"
            size="md"
            className="btn btn-small"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </Button>
          <span role="status" className="text-ink-soft text-sm tabular-nums">
            第 {page} / {pages} 页 · 共 {entries.length} 词
          </span>
          <Button
            kind="secondary"
            size="md"
            className="btn btn-small"
            disabled={page === pages}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </Button>
        </nav>
      )}
      {entries.length > 0 && (
        <ul role="list" className="grid gap-4px">
          {entries
            .slice(start, start + pageSize)
            .map(({ word, meaning, status, correct, attempts }) => (
              <li
                key={word}
                className="flex flex-wrap gap-x-12px gap-y-4px items-center bg-panel-2 py-8px px-12px"
              >
                <span className="flex-1 min-w-0 basis-12rem">
                  <span className="flex flex-wrap items-baseline gap-x-10px">
                    <b lang="en">{word}</b>
                    <Phonetic word={word} />
                  </span>
                  {meaning}
                </span>
                <span className="text-sm text-ink-soft tabular-nums">
                  {status}
                  {attempts > 0 && ` · 答对 ${correct}/${attempts} 次`}
                </span>
                <PronounceButton word={word} />
              </li>
            ))}
        </ul>
      )}
    </>
  );
}

/** Summarize only the active book, counting both battle and camp attempts. */
function StudyProgress() {
  /** A zero-attempt book has no accuracy yet. */
  const { total, unseen, learning, mastered, mistakes, correct, attempts } = Study.progress;
  /** Each count is paired with its unit so progress and accuracy are not confused. */
  const counts = [
    ["已掌握", `${mastered} / ${total} 词`],
    ["学习中", `${learning} 词`],
    ["未学习", `${unseen} 词`],
    ["错词本", `${mistakes} 词`],
    ["答对次数", `${correct} / ${attempts} 次`],
    ["正确率", attempts ? `${Math.round((correct / attempts) * 100)}%` : "尚未作答"],
  ];
  return (
    <>
      <dl className="grid grid-cols-2 gap-8px">
        {counts.map(([label, value]) => (
          <div key={label} className="bg-panel-2 p-12px">
            <dt className="text-ink-soft text-sm">{label}</dt>
            <dd className="text-gold-bright font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-ink-soft">
        战斗和营地都计入进度。连续答对 {Study.settings.mastery}{" "}
        次且不在错词本中，才算已掌握。答错后重新计数。
      </p>
    </>
  );
}

/** Reflect only changes accepted by the independent study profile. */
function StudySettings() {
  /** The profile is the source of the initial and committed control values. */
  const [settings, setSettings] = useState(() => Study.settings);
  /** Failed changes leave both controls at their last accepted values. */
  const [error, setError] = useState("");
  /** @param {{mastery?: number, prioritizeMistakes?: boolean}} change One immediate preference. */
  function configure(change) {
    try {
      Study.configure(change);
    } catch (cause) {
      setError(cause.message);
      return;
    }
    setSettings(Study.settings);
    setError("");
  }
  return (
    <form className="grid gap-16px" onSubmit={(event) => event.preventDefault()}>
      <div className="field check grid gap-6px">
        <Checkbox
          id="study-priority"
          labelText="优先复习错词"
          checked={settings.prioritizeMistakes}
          aria-describedby="study-priority-hint"
          onChange={(event) => configure({ prioritizeMistakes: event.currentTarget.checked })}
        />
        <small id="study-priority-hint" className="text-ink-soft">
          开启后，若错词本中有单词，战斗的候选词里会包含错词。
        </small>
      </div>
      <div className="field grid gap-6px">
        <Select
          id="study-mastery"
          labelText="掌握一个单词需要连续答对"
          value={settings.mastery}
          aria-describedby="study-mastery-hint"
          onChange={(event) => configure({ mastery: Number(event.currentTarget.value) })}
        >
          {[1, 2, 3, 4, 5].map((times) => (
            <SelectItem key={times} value={times} text={`${times} 次`} />
          ))}
        </Select>
        <small id="study-mastery-hint" className="text-ink-soft">
          战斗和营地都计入连续次数，答错后重新计数。错词还须在营地拼对。设置对全部词库和角色生效。
        </small>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** Ordered menu labels double as the heading of the selected section. */
const sections = [
  "切换词库",
  "预习单词",
  "导入自定义词库",
  "查看全部单词",
  "错词本",
  "学习进度",
  "学习设置",
];

/**
 * Keep the study tasks inside one native dialog, outside the campaign state.
 * @param {{saveError: string}} props The last unacknowledged shared study write, if any.
 */
export function StudyManager({ saveError }) {
  /** An empty selection shows the menu, not an arbitrary book or exercise. */
  const [section, setSection] = useState("");
  /** Focus the new section heading, then restore the invoking button on return. */
  const heading = useRef(null);
  /** Keep the menu mounted so returning focus does not depend on text or DOM order. */
  const trigger = useRef(null);
  useLayoutEffect(() => {
    if (section) heading.current.focus();
    else trigger.current?.focus();
  }, [section]);
  /** Leave the current section without dismissing the dialog. */
  function back() {
    setSection("");
  }
  return (
    <div className="grid gap-14px [overflow-wrap:anywhere]">
      <p className="font-semibold text-gold-bright">
        <CurrentBook />
      </p>
      {Study.problem && <p className="form-error">{Study.problem}</p>}
      {saveError && <p className="form-error">{saveError}</p>}
      <div
        hidden={!!section}
        className="menu-list grid sm:grid-cols-2 gap-8px [&>button]:max-w-none"
      >
        {sections.map((name) => (
          <Button
            key={name}
            kind="secondary"
            className="btn btn-block"
            onClick={(event) => {
              trigger.current = event.currentTarget;
              setSection(name);
            }}
          >
            {name}
          </Button>
        ))}
      </div>
      {section ? (
        <>
          <div className="flex flex-wrap gap-8px items-center justify-between">
            <h3 ref={heading} tabIndex={-1} className="font-title text-ink text-lg">
              {section}
            </h3>
            <Button kind="ghost" size="md" onClick={back}>
              返回词库管理
            </Button>
          </div>
          {section === "切换词库" && <BookPicker onDone={back} />}
          {section === "预习单词" && <WordPreview onDone={back} />}
          {section === "导入自定义词库" && <BookImport onDone={back} />}
          {(section === "查看全部单词" || section === "错词本") && (
            <WordList mistakesOnly={section === "错词本"} />
          )}
          {section === "学习进度" && <StudyProgress />}
          {section === "学习设置" && <StudySettings />}
        </>
      ) : (
        <p className="text-ink-soft">
          所有角色共用词库、学习设置和进度。学习数据自动保存，不随战役存档回退。
        </p>
      )}
    </div>
  );
}
