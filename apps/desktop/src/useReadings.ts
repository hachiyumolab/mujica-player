// 検索しているときに、読みの表を読み込む。読み込めたら true（一致するものが変わるので、検索の結果を作り直す）
import { useEffect, useState } from "react";
import { loadReadings, readingsReady } from "./readings";

export function useReadings(query: string): boolean {
  const [ready, setReady] = useState(readingsReady);
  const wanted = !ready && query.trim() !== "";
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    void loadReadings().then(() => { if (alive) setReady(readingsReady()); });
    return () => { alive = false; };
  }, [wanted, query]);
  return ready;
}
