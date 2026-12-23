// 譜面を作る。EXTREME を先に決め、重要でないノーツを間引いて下の難易度を作る。
// 左右の親指の割り当てを決めながら置くので、できた譜面は、必ず 2 本の指で叩ける。
use super::audio::{self, Features, FRAME};
use serde::Serialize;

#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    #[serde(rename = "tap")]
    Tap,
    #[serde(rename = "hold")]
    Hold,
    #[serde(rename = "slide")]
    Slide,
}

/// p は（時刻ミリ秒, レーン）の並び。ロングは始まりと終わり、スライドは途中のノーツも含む
#[derive(Serialize, Clone, PartialEq, Debug)]
pub struct Note {
    pub k: Kind,
    pub p: Vec<(u32, u8)>,
}

#[derive(Serialize, PartialEq, Debug)]
pub struct Chart {
    pub bpm: f64,
    /// 最初の小節の頭（秒）と、1 小節の拍の数。小節の線と、背景の拍の動きに使う
    pub offset: f64,
    pub meter: i64,
    pub irregular: bool,
    #[serde(rename = "EASY")]
    pub easy: Vec<Note>,
    #[serde(rename = "NORMAL")]
    pub normal: Vec<Note>,
    #[serde(rename = "HARD")]
    pub hard: Vec<Note>,
    #[serde(rename = "EXTREME")]
    pub extreme: Vec<Note>,
}

pub struct Level {
    /// 1 秒あたりのノーツ（目安）
    pub density: f64,
    /// いちばん細かい間隔（拍を 12 に分けた数）
    pub step: i64,
    /// 同じ親指で続けて叩く最短の秒数
    pub gap: f64,
    /// 左右どちらの手でも、次のノーツまでの最短の秒数
    pub rest: f64,
    /// 1/4 拍以下の間隔を、続けてよい回数
    pub burst: usize,
    /// 同時押しにする割合の上限
    pub chords: f64,
    pub slides: bool,
    /// スライドの途中のノーツの間隔（拍）
    pub relay: f64,
}

pub const EASY: Level = Level { density: 1.2, step: 12, gap: 0.45, rest: 0.45, burst: 0, chords: 0.0, slides: false, relay: 0.0 };
pub const NORMAL: Level = Level { density: 2.5, step: 6, gap: 0.3, rest: 0.22, burst: 0, chords: 0.05, slides: true, relay: 1.0 };
pub const HARD: Level = Level { density: 4.5, step: 3, gap: 0.23, rest: 0.12, burst: 3, chords: 0.15, slides: true, relay: 0.5 };
pub const EXTREME: Level = Level { density: 7.5, step: 2, gap: 0.15, rest: 0.095, burst: 8, chords: 0.4, slides: true, relay: 0.5 };

/// 1 レーン動くごとに、次に叩けるまでの時間に足す秒数
pub const MOVE: f64 = 0.03;
pub const SLIDE_SPEED: f64 = 8.0; // レーン毎秒
const START: f64 = 2.0; // 最初のノーツは、これより後
const REACH: [(i32, i32); 2] = [(0, 3), (2, 5)];

/// 緩急を付ける単位（小節）
const PHRASE: i64 = 2;
// ノーツの数を、静かな所でどこまで減らし、盛り上がる所でどこまで増やすか（曲の平均を 1 とした倍率）
const CALM: f64 = 0.5;
const PEAK: f64 = 1.3;

// 置く候補。slot は拍を 12 に分けた番号
struct Cand {
    slot: i64,
    time: f64,
    phrase: usize,
    weight: f32,
    band: usize,
    hold: f64, // 伸びる音なら、その秒数
    rise: i32, // 伸びる間に音の高さが上がれば +1、下がれば -1
}

struct Grid {
    bpm: f64,
    offset: f64,
    bar: i64, // 小節の頭の拍の番号
    meter: i64,
}

impl Grid {
    fn time(&self, slot: i64) -> f64 {
        self.offset + slot as f64 * 60.0 / self.bpm / 12.0
    }
    /// 何番目の区切りか（最初の小節より前は 0）
    fn phrase(&self, time: f64) -> usize {
        let length = (PHRASE * self.meter) as f64 * 60.0 / self.bpm;
        ((time - self.time(self.bar * 12)) / length + 1.0).max(0.0) as usize
    }
    fn weight(&self, slot: i64) -> f32 {
        let beat = slot.div_euclid(12);
        match slot.rem_euclid(12) {
            0 if (beat - self.bar).rem_euclid(self.meter) == 0 => 1.6,
            0 => 1.35,
            6 => 1.0,
            3 | 9 => 0.7,
            4 | 8 => 0.6,
            _ => 0.4,
        }
    }
}

fn level_at(values: &[f32], time: f64, radius: usize) -> f32 {
    let at = Features::frame(time).min(values.len().saturating_sub(1));
    values[at.saturating_sub(radius)..(at + radius + 1).min(values.len())].iter().copied().fold(0.0, f32::max)
}

// 小節の頭：3 拍子と 4 拍子で、頭の拍がいちばん目立つ区切り方を選ぶ
fn bars(f: &Features, bpm: f64, offset: f64) -> (i64, i64) {
    let beat = 60.0 / bpm;
    let strengths: Vec<f32> = (0..).map(|i| offset + i as f64 * beat).take_while(|t| Features::frame(*t) < f.onset.len())
        .map(|t| level_at(&f.flux[0], t, 4) + 0.3 * level_at(&f.flux[1], t, 4)).collect();
    let all = strengths.iter().sum::<f32>() / strengths.len().max(1) as f32 + 1e-6;
    let mut best = (0i64, 4i64, 0.0f32);
    for meter in [4i64, 3] {
        for phase in 0..meter {
            let mine: Vec<f32> = strengths.iter().skip(phase as usize).step_by(meter as usize).copied().collect();
            let score = mine.iter().sum::<f32>() / mine.len().max(1) as f32 / all * if meter == 4 { 1.1 } else { 1.0 };
            if score > best.2 {
                best = (phase, meter, score);
            }
        }
    }
    (best.0, best.1)
}

// 10 秒ごとに、立ち上がりが拍の目盛りに合っているかを調べる。合わない区間は true
fn loose_sections(f: &Features, peaks: &[usize], grid: &Grid) -> Vec<bool> {
    let quarter = 60.0 / grid.bpm / 4.0;
    let sections = (f.onset.len() as f64 * FRAME / 10.0).ceil() as usize;
    let mut errors = vec![Vec::new(); sections];
    // 弱い細かな音は目盛りの外にも多いので、強い立ち上がりだけで調べる。1/4 拍か 3 連の、近いほうとの差を見る
    let strong = f.onset.iter().sum::<f32>() / f.onset.len().max(1) as f32 * 6.0;
    for &peak in peaks.iter().filter(|&&p| f.onset[p] > strong) {
        let t = Features::time(peak);
        let off = |step: f64| ((t - grid.offset) / step - ((t - grid.offset) / step).round()).abs() * step;
        let error = off(quarter).min(off(quarter * 4.0 / 3.0));
        if let Some(list) = errors.get_mut((t / 10.0) as usize) {
            list.push(error);
        }
    }
    errors.into_iter().map(|mut list| {
        list.sort_by(f64::total_cmp);
        list.len() >= 8 && list[list.len() / 2] > 0.025
    }).collect()
}

// これより小さい音は、無音とみなす
fn silence(f: &Features) -> f32 {
    let mut loud = f.rms.clone();
    loud.sort_by(f32::total_cmp);
    loud.get(loud.len() * 9 / 10).copied().unwrap_or(0.0) * 0.08
}

// 区切りごとの、ノーツを置く重み（鳴っている秒数 × 倍率）。倍率は、その曲の平均の盛り上がりとの比。
// 盛り上がりは、音の大きさ・厚み（中音の強さ）・動き（中音と高音の変化）の積で測る。立ち上がりの強さは、静かな所でも変わらないので使わない。
// 起伏の小さい曲ではほぼ一定で、起伏の大きい曲ほど差が開く
fn swell(f: &Features, grid: &Grid) -> Vec<f64> {
    let quiet = silence(f);
    let second = (1.0 / FRAME) as usize;
    let sounding: Vec<bool> = f.rms.chunks(second).map(|part| part.iter().any(|&v| v > quiet)).collect();
    let mut parts = vec![(0.0f64, [0.0f64; 4]); grid.phrase(Features::time(f.rms.len())) + 1]; // 秒数と、材料ごとの合計
    for i in (START / FRAME) as usize..f.rms.len() {
        if sounding[i / second] {
            let (seconds, sums) = &mut parts[grid.phrase(Features::time(i))];
            *seconds += FRAME;
            for (sum, value) in sums.iter_mut().zip([f.rms[i], f.body[i], f.flux[1][i], f.flux[2][i]]) {
                *sum += value as f64 * FRAME;
            }
        }
    }
    let energy: Vec<f64> = parts.iter().map(|(seconds, sums)| sums.iter().map(|sum| sum / seconds.max(FRAME)).product()).collect();
    let total: f64 = parts.iter().map(|part| part.0).sum();
    let mean = (parts.iter().zip(&energy).map(|(part, e)| part.0 * e).sum::<f64>() / total).max(f64::MIN_POSITIVE);
    parts.iter().zip(&energy).map(|(part, e)| part.0 * (e / mean).clamp(CALM, PEAK)).collect()
}

fn candidates(f: &Features, grid: &Grid, peaks: &[usize], loose: &[bool]) -> Vec<Cand> {
    let end = f.onset.len() as f64 * FRAME;
    let silence = silence(f);
    let mean = f.onset.iter().sum::<f32>() / f.onset.len().max(1) as f32 + 1e-6;
    let is_loose = |t: f64| loose.get((t / 10.0) as usize).copied().unwrap_or(false);
    let near_peak = |t: f64| {
        let at = Features::frame(t);
        let i = peaks.partition_point(|&p| p < at);
        [i.checked_sub(1), Some(i)].into_iter().flatten().filter_map(|i| peaks.get(i)).map(|&p| (p, (Features::time(p) - t).abs())).min_by(|a, b| a.1.total_cmp(&b.1)).filter(|(_, d)| *d <= 0.04)
    };
    let mut out: Vec<Cand> = Vec::new();
    let first = ((START - grid.offset) / (60.0 / grid.bpm / 12.0)).ceil() as i64;
    for slot in first.. {
        let mut time = grid.time(slot);
        if time > end - 1.0 {
            break;
        }
        // 1/4 拍と 1/6 拍の目盛りは、音が無くても候補にする。3 連は、立ち上がりがある所だけ
        let found = near_peak(time);
        let fraction = slot.rem_euclid(12);
        let usable = match fraction {
            0 | 3 | 6 | 9 => true,
            // 1/4 拍の音を、すぐ隣の 3 連の目盛りにも数えない
            2 | 4 | 8 | 10 => found.is_some_and(|(_, off)| off < 60.0 / grid.bpm / 24.0),
            _ => false,
        };
        if !usable || level_at(&f.rms, time, 8) <= silence {
            continue;
        }
        let strength = level_at(&f.onset, time, 5) / mean;
        if let (true, Some((peak, _))) = (is_loose(time), found) {
            time = Features::time(peak); // 目盛りに合わない区間は、立ち上がりの時刻をそのまま使う
            if out.last().is_some_and(|last| time - last.time < 0.05) {
                continue;
            }
        }
        let band = (0..3).max_by(|&a, &b| {
            let of = |x: usize| level_at(&f.flux[x], time, 5) / (f.flux[x].iter().sum::<f32>() + 1e-6);
            of(a).total_cmp(&of(b))
        }).unwrap();
        out.push(Cand { slot, time, phrase: grid.phrase(time), weight: (strength + 0.05) * grid.weight(slot), band, hold: 0.0, rise: 0 });
    }
    sustain(f, grid, &mut out);
    out
}

// 立ち上がりのあと、同じ高さの音が続くものを、伸びる音にする（打楽器は高さが定まらないので、選ばれない）
fn sustain(f: &Features, grid: &Grid, out: &mut [Cand]) {
    let beat = 60.0 / grid.bpm;
    let mut sorted = f.body.clone();
    sorted.sort_by(f32::total_cmp);
    let usual = sorted.get(sorted.len() / 2).copied().unwrap_or(0.0);
    let at = |t: f64| Features::frame(t).min(f.body.len() - 1);
    for c in out.iter_mut() {
        if c.slot.rem_euclid(12) != 0 && c.slot.rem_euclid(12) != 6 {
            continue;
        }
        // 1/4 拍ごとに高さを調べる。大きさが保たれ、高さが少しずつしか変わらない間を、伸びているとみなす
        let pitch = |step: u32| f.pitch[at(c.time + 0.06 + step as f64 * beat / 4.0)];
        let start = f.body[at(c.time + 0.06)];
        let (mut steps, mut jumps) = (0u32, 0u32);
        while steps < 16 {
            let body = f.body[at(c.time + 0.06 + (steps + 1) as f64 * beat / 4.0)];
            if body < start * 0.5 || body < usual {
                break;
            }
            if (pitch(steps + 1) - pitch(steps)).abs() > pitch(steps) * 0.12 {
                jumps += 1;
                if jumps > 1 + steps / 6 {
                    break;
                }
            }
            steps += 1;
        }
        let length = (steps / 2) as f64 * beat / 2.0;
        if length < beat.max(0.5) {
            continue;
        }
        c.hold = length;
        let (before, after) = (pitch(0), pitch((steps / 2) * 2 - 1));
        c.rise = if after > before * 1.12 { 1 } else if after < before * 0.88 { -1 } else { 0 };
    }
}

#[derive(Clone, Copy)]
struct Hand {
    free: f64, // この時刻まで、押し続けている
    last: f64, // 最後に叩いた（離した）時刻
    lane: i32,
}

// 同じ小節の並びには同じレーンを使う。低い音は左、高い音は右を基本にする
fn pattern(bar: &[(i64, usize)]) -> u64 {
    bar.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, &(slot, band)| (h ^ (slot as u64 * 7 + band as u64 + 1)).wrapping_mul(0x100_0000_01b3))
}

fn wanted_lane(c: &Cand, shape: u64, place: i64, index: usize) -> i32 {
    let mix = (shape ^ (place as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15)).wrapping_mul(0xff51_afd7_ed55_8ccd) >> 32;
    match c.band {
        0 => (mix % 3) as i32,
        2 => 3 + (mix % 3) as i32,
        _ => if index % 2 == 0 { (mix % 3) as i32 } else { 3 + (mix % 3) as i32 },
    }
}

// picked：置く順（時刻順）の候補と、同時押しにするか
fn place(picked: &[(&Cand, bool, i32)], level: &Level, grid: &Grid) -> Vec<Note> {
    let beat = 60.0 / grid.bpm;
    let mut hands = [Hand { free: 0.0, last: -9.0, lane: 1 }, Hand { free: 0.0, last: -9.0, lane: 4 }];
    let mut previous = (-9.0f64, 0usize); // 直前に叩いた時刻と手
    let mut notes: Vec<Note> = Vec::new();
    let mut held_until = 0.0; // 押し続けるノーツの終わり。続けて置くと叩く所が減るので、間を空ける
    for &(c, chord, wanted) in picked {
        let fast = c.time - previous.0 <= beat / 4.0 + 0.005;
        let mut used: Vec<(usize, i32)> = Vec::new();
        let parts = if chord { 2 } else { 1 };
        for part in 0..parts {
            let target = if part == 1 { 5 - used.first().map_or(wanted, |u| u.1) } else { wanted };
            let prefer = usize::from(target >= 3);
            let mut choice = None;
            'search: for distance in 0..=3 {
                for hand in [prefer, 1 - prefer] {
                    // 速い連打は、左右交互にする（もう片方が押し続けている間は、片手で叩く）
                    if fast && !chord && hand == previous.1 && hands[1 - hand].free < c.time {
                        continue;
                    }
                    if used.iter().any(|u| u.0 == hand) {
                        continue;
                    }
                    for lane in [target - distance, target + distance] {
                        let (low, high) = REACH[hand];
                        let h = &hands[hand];
                        let other = &hands[1 - hand];
                        if lane < low || lane > high || c.time < h.free + level.gap - 1e-9 {
                            continue;
                        }
                        if c.time - h.last < level.gap + MOVE * (lane - h.lane).abs() as f64 - 1e-9 {
                            continue;
                        }
                        // 左の親指が、右の親指より右に来ないようにする
                        let crossing = |mine: i32, theirs: i32| if hand == 0 { mine >= theirs } else { mine <= theirs };
                        if (other.free >= c.time && crossing(lane, other.lane)) || used.iter().any(|u| crossing(lane, u.1)) {
                            continue;
                        }
                        choice = Some((hand, lane));
                        break 'search;
                    }
                }
            }
            let Some((hand, lane)) = choice else { continue };
            used.push((hand, lane));
            let ms = |t: f64| (t * 1000.0).round() as u32;
            let mut note = Note { k: Kind::Tap, p: vec![(ms(c.time), lane as u8)] };
            let mut end = c.time;
            let mut end_lane = lane;
            // 押し続けるノーツは、もう片方の手が空いているときだけ置く
            if part == 0 && !chord && c.hold > 0.0 && c.time >= held_until + beat * 4.0 {
                end = c.time + c.hold;
                held_until = end;
                let (low, high) = REACH[hand];
                let move_to = (lane + c.rise * 2).clamp(low, high);
                if level.slides && c.rise != 0 && move_to != lane && (move_to - lane).abs() as f64 / c.hold <= SLIDE_SPEED / 2.0 {
                    note.k = Kind::Slide;
                    let pieces = (c.hold / (beat * level.relay)).round().max(1.0) as u32;
                    for i in 1..pieces {
                        let u = i as f64 / pieces as f64;
                        note.p.push((ms(c.time + c.hold * u), (lane as f64 + (move_to - lane) as f64 * u).round() as u8));
                    }
                    end_lane = move_to;
                } else {
                    note.k = Kind::Hold;
                }
                note.p.push((ms(end), end_lane as u8));
                hands[hand].free = end;
            }
            hands[hand].last = end;
            hands[hand].lane = end_lane;
            previous = (c.time, hand);
            notes.push(note);
        }
    }
    notes
}

// 区切りごとの、叩く数（ロングは始まりだけ、スライドは途中も数える）
fn units(notes: &[Note], grid: &Grid, count: usize) -> Vec<f64> {
    let mut out = vec![0.0; count];
    for note in notes {
        for &(time, _) in &note.p[..note.p.len() - usize::from(note.k == Kind::Hold)] {
            out[grid.phrase(time as f64 / 1000.0).min(count - 1)] += 1.0;
        }
    }
    out
}

// 区切りごとの目安を、整数にする。端数は次の区切りへ送る
fn whole(goal: &[f64], share: f64) -> Vec<usize> {
    let mut sum = 0.0f64;
    goal.iter().map(|g| {
        let from = sum.round();
        sum += g * share;
        (sum.round() - from) as usize
    }).collect()
}

// 重要な順に、間隔の決まりを守れるものだけを、区切りごとの数（room）まで選ぶ
fn pick(cands: &[Cand], ranked: &[usize], level: &Level, beat: f64, mut room: Vec<usize>) -> Vec<usize> {
    let mut chosen = vec![false; cands.len()];
    let mut triplet = std::collections::HashMap::new(); // その拍を、3 連で刻むか（1/4 拍と混ぜると、近すぎる 2 つができる）
    for &i in ranked {
        if room[cands[i].phrase] == 0 {
            continue;
        }
        let kind = match cands[i].slot.rem_euclid(12) {
            0 | 6 => None,
            3 | 9 => Some(false),
            _ => Some(true),
        };
        let of_beat = cands[i].slot.div_euclid(12);
        if kind.is_some_and(|k| triplet.get(&of_beat).is_some_and(|&t| t != k)) {
            continue;
        }
        // 前後の選んだノーツまでの秒数を、近い順にたどる
        let before = (0..i).rev().filter(|&k| chosen[k]);
        let after = (i + 1..cands.len()).filter(|&k| chosen[k]);
        let fast = |mut near: Box<dyn Iterator<Item = usize> + '_>| {
            let mut from = cands[i].time;
            let mut runs = 0;
            while let Some(k) = near.next() {
                let apart = (cands[k].time - from).abs();
                if runs == 0 && apart < level.rest - 1e-9 {
                    return None;
                }
                if apart > beat / 4.0 + 0.005 {
                    break;
                }
                runs += 1;
                from = cands[k].time;
            }
            Some(runs)
        };
        let (Some(a), Some(b)) = (fast(Box::new(before)), fast(Box::new(after))) else { continue };
        if a + b > level.burst {
            continue;
        }
        chosen[i] = true;
        room[cands[i].phrase] -= 1;
        if let Some(k) = kind {
            triplet.insert(of_beat, k);
        }
    }
    (0..cands.len()).filter(|&i| chosen[i]).collect()
}

// 目安の数になるように選んで置く。置けずに減った分や、スライドの途中のノーツで増えた分は、選ぶ数を変えてやり直す
fn build(cands: &[Cand], lanes: &[i32], level: &Level, grid: &Grid, swell: &[f64]) -> Vec<Note> {
    let fits: Vec<usize> = (0..cands.len()).filter(|&i| {
        let fraction = cands[i].slot.rem_euclid(12);
        // EASY は 1 拍、NORMAL は半拍、HARD は 1/4 拍と 3 連、EXTREME は 1/6 拍まで
        match level.step { 12 => fraction == 0, 6 => fraction % 6 == 0, 3 => fraction % 3 == 0 || fraction % 4 == 0, _ => true }
    }).collect();
    let mut ranked = fits.clone();
    ranked.sort_by(|&a, &b| cands[b].weight.total_cmp(&cands[a].weight).then(a.cmp(&b)));
    let goal: Vec<f64> = swell.iter().map(|s| s * level.density).collect();
    let mut want = goal.clone();
    let mut best = (f64::INFINITY, Vec::new()); // 目安との差と、その譜面
    for _ in 0..5 {
        let picked = pick(cands, &ranked, level, 60.0 / grid.bpm, whole(&want, 1.0 / (1.0 + level.chords)));
        // 音が鳴っているのに 8 秒以上ノーツが無い区間を作らない
        let mut filled = Vec::new();
        let mut last = START;
        for i in picked {
            while cands[i].time - last > 7.0 {
                let strongest = fits.iter().copied().filter(|&j| cands[j].time > last + 1.0 && cands[j].time <= last + 7.0)
                    .max_by(|&a, &b| cands[a].weight.total_cmp(&cands[b].weight));
                let Some(j) = strongest else { break };
                filled.push(j);
                last = cands[j].time;
            }
            filled.push(i);
            last = cands[i].time;
        }
        // 足りない分は、強い音を同時押しにする。両手を使うので、前後に叩ける間がある、拍と半拍の所だけに置く。
        // 同時押しどうしは、さらに倍の間を空ける（速い曲で、同時押しの連打にしない）
        let mut chords = vec![false; filled.len()];
        let mut left = whole(&want, 1.0);
        for &i in &filled {
            left[cands[i].phrase] = left[cands[i].phrase].saturating_sub(1);
        }
        let mut limit = (filled.len() as f64 * level.chords).round() as usize;
        let mut strong: Vec<usize> = (0..filled.len()).filter(|&k| cands[filled[k]].slot.rem_euclid(6) == 0).collect();
        strong.sort_by(|&a, &b| cands[filled[b]].weight.total_cmp(&cands[filled[a]].weight).then(a.cmp(&b)));
        for k in strong {
            let free = |other: usize| (cands[filled[k]].time - cands[filled[other]].time).abs() >= level.gap * if chords[other] { 2.0 } else { 1.0 } - 1e-9;
            let room = &mut left[cands[filled[k]].phrase];
            if limit > 0 && *room > 0 && (k == 0 || free(k - 1)) && (k + 1 == filled.len() || free(k + 1)) {
                chords[k] = true;
                *room -= 1;
                limit -= 1;
            }
        }
        let list: Vec<(&Cand, bool, i32)> = filled.iter().zip(&chords).map(|(&i, &chord)| (&cands[i], chord, lanes[i])).collect();
        let notes = place(&list, level, grid);
        let got = units(&notes, grid, goal.len());
        let off: f64 = goal.iter().zip(&got).map(|(g, n)| (g - n).abs()).sum();
        if off < best.0 {
            best = (off, notes);
        }
        for ((want, goal), got) in want.iter_mut().zip(&goal).zip(got) {
            *want = (*want + goal - got).max(0.0);
        }
    }
    best.1
}

/// progress には、進み具合（百分率）を渡していく
pub fn chart(samples: &[f32], progress: &dyn Fn(u8)) -> Chart {
    let f = audio::features(samples, &|done| progress(10 + (done * 50.0) as u8));
    let (bpm, offset) = audio::tempo(&f.onset);
    progress(75);
    let (bar, meter) = bars(&f, bpm, offset);
    let grid = Grid { bpm, offset, bar, meter };
    let peaks = audio::peaks(&f.onset);
    let loose = loose_sections(&f, &peaks, &grid);
    let cands = candidates(&f, &grid, &peaks, &loose);
    // レーンは、小節ごとの音の並びから決める（同じフレーズは同じ並びになる）
    let bar_of = |slot: i64| (slot.div_euclid(12) - bar).div_euclid(meter);
    let mut lanes = Vec::with_capacity(cands.len());
    let mut from = 0;
    while from < cands.len() {
        let to = from + cands[from..].iter().take_while(|c| bar_of(c.slot) == bar_of(cands[from].slot)).count();
        let place_of = |slot: i64| (slot - bar * 12).rem_euclid(12 * meter);
        let strong: Vec<(i64, usize)> = cands[from..to].iter().filter(|c| c.slot.rem_euclid(6) == 0).map(|c| (place_of(c.slot), c.band)).collect();
        let shape = pattern(&strong);
        lanes.extend(cands[from..to].iter().enumerate().map(|(i, c)| wanted_lane(c, shape, place_of(c.slot), i)));
        from = to;
    }
    let swell = swell(&f, &grid);
    progress(80);
    let done = std::cell::Cell::new(80);
    let make = |level: &Level| {
        let notes = build(&cands, &lanes, level, &grid, &swell);
        done.set(done.get() + 5);
        progress(done.get());
        notes
    };
    Chart {
        bpm,
        offset: (grid.time(bar * 12) * 1000.0).round() / 1000.0,
        meter,
        irregular: loose.iter().filter(|&&x| x).count() * 10 >= loose.len().max(1),
        easy: make(&EASY),
        normal: make(&NORMAL),
        hard: make(&HARD),
        extreme: make(&EXTREME),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::TAU;

    // 128 BPM の合成した曲：太鼓（毎拍）、小太鼓（2・4 拍）、金物（半拍ごと）、途中に伸びる音
    fn song(seconds: f64) -> Vec<f32> {
        let rate = audio::RATE as f32;
        let beat = 60.0 / 128.0f32;
        let mut noise = 12345u32;
        (0..(seconds * audio::RATE) as usize).map(|i| {
            let t = i as f32 / rate - 0.5;
            if t < 0.0 {
                return 0.0;
            }
            noise = noise.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            let white = (noise >> 16) as f32 / 32_768.0 - 1.0;
            let into = t % beat;
            let number = (t / beat) as u32;
            let mut v = 0.8 * (TAU * 60.0 * into).sin() * (-into * 25.0).exp();
            if number % 2 == 1 {
                v += 0.4 * white * (-into * 40.0).exp();
            }
            let half = t % (beat / 2.0);
            v += 0.15 * (TAU * 6000.0 * half).sin() * (-half * 80.0).exp();
            if number % 16 >= 12 {
                let along = (t % (beat * 4.0)) / (beat * 4.0);
                v += 0.25 * (TAU * (400.0 * t + 200.0 * along * along)).sin();
            }
            v
        }).collect()
    }

    fn total(notes: &[Note]) -> usize {
        notes.iter().map(|n| n.p.len() - usize::from(n.k == Kind::Hold)).sum()
    }

    // 生成とは別の調べ方：左右どちらの手で叩くかを、すべての場合から探す
    fn playable(notes: &[Note], level: &Level) -> bool {
        let mut states: Vec<[(f64, f64, i32); 2]> = vec![[(-9.0, -9.0, 1), (-9.0, -9.0, 4)]]; // (始まり, 終わり, レーン)
        for note in notes {
            let time = note.p[0].0 as f64 / 1000.0;
            let lane = note.p[0].1 as i32;
            let end = note.p.last().unwrap();
            let mut next = Vec::new();
            for state in &states {
                for hand in 0..2 {
                    let (low, high) = REACH[hand];
                    if note.p.iter().any(|&(_, l)| (l as i32) < low || l as i32 > high) {
                        continue;
                    }
                    let (_, free, last) = state[hand];
                    if time - free < level.gap + MOVE * (lane - last).abs() as f64 - 0.002 {
                        continue;
                    }
                    let other = state[1 - hand];
                    if other.1 >= time && (if hand == 0 { lane >= other.2 } else { lane <= other.2 }) {
                        continue;
                    }
                    let mut after = *state;
                    after[hand] = (time, end.0 as f64 / 1000.0, end.1 as i32);
                    if !next.contains(&after) {
                        next.push(after);
                    }
                }
            }
            next.truncate(64);
            if next.is_empty() {
                return false;
            }
            states = next;
        }
        true
    }

    #[test]
    fn テンポと拍の位置が_合成した曲と合う() {
        let f = audio::features(&song(30.0), &|_| {});
        let (bpm, offset) = audio::tempo(&f.onset);
        assert!((bpm - 128.0).abs() < 0.05, "bpm {bpm}");
        let beat = 60.0 / 128.0;
        let error = (offset - 0.5 + beat / 2.0).rem_euclid(beat) - beat / 2.0;
        assert!(error.abs() < 0.012, "ずれ {error}");
    }

    #[test]
    fn 四つの難易度は_叩けて_決まりを守り_毎回同じになる() {
        let audio = song(60.0);
        let made = chart(&audio, &|_| {});
        assert_eq!(made, chart(&audio, &|_| {}));
        assert!(!made.irregular);
        let mut before = 0;
        for (notes, level) in [(&made.easy, &EASY), (&made.normal, &NORMAL), (&made.hard, &HARD), (&made.extreme, &EXTREME)] {
            let count = total(notes);
            assert!(count > before, "難易度が上がると増える: {count} <= {before}");
            before = count;
            assert!(playable(notes, level), "2 本の指で叩けない（{} 毎秒）", level.density);
            assert!(notes[0].p[0].0 >= 1990);
            assert!(notes.windows(2).all(|w| w[0].p[0].0 <= w[1].p[0].0));
            assert!(notes.windows(2).all(|w| w[1].p[0].0 - w[0].p[0].0 < 8000));
            // 同時押しのほかは、決めた間隔より近づけない。速い連打は、決めた回数より続けない
            let gaps: Vec<u32> = notes.windows(2).map(|w| w[1].p[0].0 - w[0].p[0].0).filter(|&g| g > 0).collect();
            assert!(gaps.iter().all(|&g| g as f64 >= level.rest * 1000.0 - 1.0), "近すぎる: {:?} ms", gaps.iter().min());
            let quarter = 60_000.0 / made.bpm / 4.0 + 5.0;
            let longest = gaps.iter().fold((0, 0), |(run, best), &g| {
                let run = if g as f64 <= quarter { run + 1 } else { 0 };
                (run, best.max(run))
            }).1;
            assert!(longest <= level.burst, "連打が {longest} 回続く");
            assert!(count as f64 / 58.0 <= level.density * 1.1, "多すぎる: {} 毎秒", count as f64 / 58.0);
            if level.chords == 0.0 {
                assert!(notes.windows(2).all(|w| w[0].p[0].0 < w[1].p[0].0));
            }
            if !level.slides {
                assert!(notes.iter().all(|n| n.k != Kind::Slide));
            }
        }
        let beat = 60_000.0 / made.bpm;
        assert!(made.easy.iter().all(|n| {
            let off = (n.p[0].0 as f64 - made.offset * 1000.0).rem_euclid(beat);
            off.min(beat - off) < 2.0
        }), "拍の線と、拍の上のノーツが合わない");
        let rate = total(&made.easy) as f64 / 58.0;
        assert!((1.0..1.4).contains(&rate), "EASY {rate}");
        assert!(made.extreme.iter().any(|n| n.k != Kind::Tap), "伸びる音がある");
    }

    #[test]
    fn 静かな所ではノーツが減り_盛り上がる所では増える() {
        // 20〜40 秒だけ、音を小さくした曲
        let audio: Vec<f32> = song(60.0).iter().enumerate().map(|(i, v)| if (20.0..40.0).contains(&(i as f64 / audio::RATE)) { v * 0.2 } else { *v }).collect();
        let made = chart(&audio, &|_| {});
        for (notes, level) in [(&made.easy, &EASY), (&made.normal, &NORMAL), (&made.hard, &HARD), (&made.extreme, &EXTREME)] {
            let rate = |from: u32, to: u32| notes.iter().filter(|n| (from..to).contains(&n.p[0].0)).count() as f64 / (to - from) as f64 * 1000.0;
            let (calm, loud) = (rate(22_000, 38_000), rate(42_000, 58_000));
            assert!(calm > 0.0 && loud > calm * 1.5, "静かな所 {calm:.1}、盛り上がる所 {loud:.1}（毎秒）");
            assert!(playable(notes, level));
        }
    }

    #[test]
    fn 無音の曲では_ノーツが無い() {
        let made = chart(&vec![0.0; 24_000 * 20], &|_| {});
        assert!(made.easy.is_empty() && made.extreme.is_empty());
    }
}
