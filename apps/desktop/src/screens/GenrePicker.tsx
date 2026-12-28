// 「ジャンルを編集…」の窓。ライブラリにあるジャンルから選ぶか、新しいジャンルを入力し、「保存」で選んだ曲すべてに反映する。
import { useState } from "react";
import { t } from "../i18n";
import { PlusIcon } from "../icons";
import { genreNames } from "./genreStyle";
import type { Track } from "./libraryData";
import { CheckPicker } from "./CheckPicker";
import "./GenrePicker.css";

type Props = {
  tracks: Track[];
  library: string[]; // ライブラリにあるジャンル（曲の多い順）
  onApply: (choices: ReadonlyMap<string, boolean>) => void; // チェックを変えたジャンルだけ（true = 足す／false = 外す）
  onClose: () => void;
};

export function GenrePicker({ tracks, library, onApply, onClose }: Props) {
  const [choices, setChoices] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [added, setAdded] = useState<string[]>([]); // ここで入力した、新しいジャンル
  const [draft, setDraft] = useState("");
  const [current] = useState(() => tracks.map((track) => genreNames(track.genre)));

  // 付いているジャンルを先に並べる。チェックを変えても、並びは動かさない
  const used = new Set(current.flat());
  const names = [...added, ...library.filter((name) => used.has(name)), ...library.filter((name) => !used.has(name))];
  const items = names.map((name) => ({ key: name, label: name, states: current.map((genres) => genres.includes(name)) }));

  // 入力したジャンルにチェックを付ける
  function withDraft() {
    const next = new Map(choices);
    for (const name of genreNames(draft)) {
      if (current.every((genres) => genres.includes(name))) next.delete(name);
      else next.set(name, true);
    }
    return next;
  }

  function add() {
    setAdded([...genreNames(draft).filter((name) => !names.includes(name)), ...added]);
    setChoices(withDraft());
    setDraft("");
  }

  return (
    <CheckPicker title={t("genreEdit.title")} action={t("lib.save")} tracks={tracks} items={items} choices={choices} onChoices={setChoices}
      ready={!!draft.trim()} onApply={() => onApply(withDraft())} onClose={onClose}>
      <form className="genre-new" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input value={draft} maxLength={100} aria-label={t("genreEdit.new")} placeholder={t("genreEdit.new")} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit" className="btn" disabled={!draft.trim()}><PlusIcon />{t("ref.add")}</button>
      </form>
      <p className="genre-note">{t("genreEdit.note")}</p>
    </CheckPicker>
  );
}
