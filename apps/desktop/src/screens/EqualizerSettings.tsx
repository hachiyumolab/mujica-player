import { useRef, useState } from "react";
import { t } from "../i18n";
import {
  addEqPreset, chooseEqPreset, EQ_FREQUENCIES, EQ_LIMIT, EQ_NAME_LIMIT, EQ_PRESETS,
  removeEqPreset, savedEqKey, type BuiltinEqPreset, type Equalizer,
} from "../player/equalizer";
import { ConfirmDialog } from "./ConfirmDialog";
import "./EqualizerSettings.css";

const BUILTINS = Object.keys(EQ_PRESETS) as BuiltinEqPreset[];
const frequencyLabel = (hz: number) => hz < 1000 ? `${hz} Hz` : `${hz / 1000} kHz`;
const decibelLabel = (value: number) => `${value > 0 ? "+" : ""}${value} dB`;

export function EqualizerControls({ value, onChange }: { value: Equalizer; onChange: (value: Equalizer) => void }) {
  const select = useRef<HTMLSelectElement>(null);
  const [nameOpen, setNameOpen] = useState(false);
  const [name, setName] = useState("");
  const [duplicate, setDuplicate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const selectedSaved = value.saved.find((preset) => savedEqKey(preset.name) === value.selected);

  function closeName() {
    setNameOpen(false);
    setName("");
    setDuplicate(false);
  }

  return (
    <div className="eq-controls">
      <div className="eq-preset-row">
        <label className="eq-preset-field">
          <span>{t("eq.preset")}</span>
          <select className="set-input" ref={select} value={value.selected} onChange={(event) => onChange(chooseEqPreset(value, event.currentTarget.value))}>
            <option value="custom" disabled>{t("eq.custom")}</option>
            <optgroup label={t("eq.builtin")}>
              {BUILTINS.map((key) => <option key={key} value={key}>{t(`eq.${key}`)}</option>)}
            </optgroup>
            {value.saved.length > 0 && <optgroup label={t("eq.saved")}>
              {value.saved.map((preset) => <option key={preset.name} value={savedEqKey(preset.name)}>{preset.name}</option>)}
            </optgroup>}
          </select>
        </label>
        <button className="btn" type="button" onClick={() => setNameOpen(true)}>{t("eq.save")}</button>
        {selectedSaved && <button className="btn" type="button" onClick={() => setConfirmDelete(true)}>{t("eq.delete")}</button>}
      </div>
      {nameOpen && (
        <form className="eq-name-form" onSubmit={(event) => {
          event.preventDefault();
          const next = addEqPreset(value, name);
          if (!next) { setDuplicate(true); return; }
          onChange(next);
          closeName();
          select.current?.focus();
        }}>
          <label className="eq-preset-field">
            <span>{t("eq.name")}</span>
            <input className="set-input" maxLength={EQ_NAME_LIMIT} value={name} autoFocus
              onChange={(event) => { setName(event.currentTarget.value); setDuplicate(false); }} />
          </label>
          <button className="btn" type="submit" disabled={!name.trim()}>{t("eq.save")}</button>
          <button className="btn" type="button" onClick={() => { closeName(); select.current?.focus(); }}>{t("common.cancel")}</button>
          {duplicate && <p className="eq-error" role="alert">{t("eq.duplicate")}</p>}
        </form>
      )}

      <div className="eq-bands" role="group" aria-label={t("eq.title")}>
        {EQ_FREQUENCIES.map((hz, i) => (
          <label className="eq-band" key={hz}>
            <output>{decibelLabel(value.gains[i])}</output>
            <input type="range" min={-EQ_LIMIT} max={EQ_LIMIT} step={1} value={value.gains[i]}
              aria-label={frequencyLabel(hz)} aria-valuetext={decibelLabel(value.gains[i])}
              onChange={(event) => {
                const gain = event.currentTarget.valueAsNumber;
                onChange({ ...value, gains: value.gains.map((old, index) => index === i ? gain : old), selected: "custom" });
              }} />
            <span>{frequencyLabel(hz)}</span>
          </label>
        ))}
      </div>

      <div className="eq-preamp">
        <label>
          <span>{t("eq.preamp")}</span>
          <input type="range" min={-EQ_LIMIT} max={0} step={1} value={value.preamp} aria-label={t("eq.preamp")} aria-valuetext={decibelLabel(value.preamp)}
            onChange={(event) => onChange({ ...value, preamp: event.currentTarget.valueAsNumber, selected: "custom" })} />
          <output>{decibelLabel(value.preamp)}</output>
        </label>
        <button className="btn" type="button" onClick={() => onChange(chooseEqPreset(value, "flat"))}>{t("eq.reset")}</button>
      </div>
      <p className="set-switch-description">{t("eq.bypass")}</p>

      {confirmDelete && selectedSaved && (
        <ConfirmDialog title={t("eq.delete")} message={selectedSaved.name} confirmLabel={t("common.delete")}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            onChange(removeEqPreset(value, value.selected));
            setConfirmDelete(false);
            select.current?.focus();
          }} />
      )}
    </div>
  );
}
