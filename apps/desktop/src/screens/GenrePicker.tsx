// 「ジャンルを編集…」の窓。1 つの欄でライブラリのジャンルを絞り込み、無い名前はそのまま追加する。「保存」で選んだ曲すべてに反映する。
import { useRef, useState } from "react";
import { TOUCH } from "../device";
import { t } from "../i18n";
import { PlusIcon } from "../icons";
import { genreNames } from "./genreStyle";
import { useReadings } from "../useReadings";
import { searchGenres, type Track } from "./libraryData";
import { CheckPicker } from "./CheckPicker";

type Props = {
  tracks: Track[];
  library: string[]; // ライブラリにあるジャンル（曲の多い順）
  onApply: (choices: ReadonlyMap<string, boolean>) => void; // チェックを変えたジャンルだけ（true = 足す／false = 外す）
  onClose: () => void;
};

export function GenrePicker({ tracks, library, onApply, onClose }: Props) {
  const [choices, setChoices] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [added, setAdded] = useState<string[]>([]); // ここで追加した、ライブラリに無いジャンル
  const [query, setQuery] = useState("");
  useReadings(query);
  const input = useRef<HTMLInputElement>(null);
  const [current] = useState(() => tracks.map((track) => genreNames(track.genre)));

  // 付いているジャンルを先に並べる。チェックを変えても、並びは動かさない
  const used = new Set(current.flat());
  const names = [...added, ...library.filter((name) => used.has(name)), ...library.filter((name) => !used.has(name))];
  const found = searchGenres(names, query);
  const typed = genreNames(query);
  const items = found.map((name) => ({ key: name, label: name, states: current.map((genres) => genres.includes(name)) }));
  const hit = query.trim() ? found[0] : undefined;

  function check(targets: string[]) {
    const next = new Map(choices);
    for (const name of targets) {
      if (current.every((genres) => genres.includes(name))) next.delete(name);
      else next.set(name, true);
    }
    setChoices(next);
    setAdded([...targets.filter((name) => !names.includes(name)), ...added]);
    setQuery("");
    // 続けて入力できるように戻す。指の端末では、キーボードを閉じて一覧を見せる
    if (TOUCH) input.current?.blur();
    else input.current?.focus();
  }

  return (
    <CheckPicker title={t("genreEdit.title")} action={t("lib.save")} note={t("genreEdit.note")} tracks={tracks} items={items} choices={choices} onChoices={setChoices}
      onApply={() => onApply(choices)} onClose={onClose} hit={hit}
      more={typed.some((name) => !names.includes(name)) && <button type="button" className="btn" onClick={() => check(typed)}><PlusIcon />{t("genreEdit.add", { name: query.trim() })}</button>}>
      <form onSubmit={(e) => { e.preventDefault(); check(hit ? [hit] : typed); }}>
        {/* 指の端末では、開いたときにキーボードで一覧を隠さない */}
        <input ref={input} type="search" className="modal-search" autoFocus={!TOUCH} value={query} maxLength={100} enterKeyHint="done"
          aria-label={t("genreEdit.search")} placeholder={t("genreEdit.search")} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // 文字があるときの Esc は、窓を閉じずに文字を消す
            if (e.key !== "Escape" || !query || e.nativeEvent.isComposing) return;
            e.preventDefault();
            setQuery("");
          }} />
      </form>
    </CheckPicker>
  );
}
