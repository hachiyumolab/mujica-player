// 曲の音から、音の立ち上がり・テンポ・小節の頭を調べる。同じ音からは、必ず同じ結果になる。
use std::f64::consts::TAU;

pub const RATE: f64 = 24_000.0;
const HOP: usize = 120; // 5 ミリ秒
const SIZE: usize = 1024;
pub const FRAME: f64 = HOP as f64 / RATE;
// 強くなった瞬間が、窓のどこで最も大きく出るか（合成した音で合わせた値）
const DELAY: f64 = 0.0325;

pub struct Features {
    /// 低い音（太鼓）・中くらいの音（歌）・高い音の、急に強くなった量
    pub flux: [Vec<f32>; 3],
    pub onset: Vec<f32>,
    pub rms: Vec<f32>,
    /// 中くらいの音で、いちばん強い高さ（Hz）と、その帯の大きさ。伸びる音を見つけるのに使う
    pub pitch: Vec<f32>,
    pub body: Vec<f32>,
}

impl Features {
    pub fn time(frame: usize) -> f64 {
        frame as f64 * FRAME + DELAY
    }
    pub fn frame(time: f64) -> usize {
        ((time - DELAY) / FRAME).round().max(0.0) as usize
    }
}

// 長さが 2 のべき乗の高速フーリエ変換
fn fft(re: &mut [f32], im: &mut [f32]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let (step_im, step_re) = (-std::f32::consts::TAU / len as f32).sin_cos();
        for start in (0..n).step_by(len) {
            let (mut wr, mut wi) = (1.0f32, 0.0f32);
            for k in start..start + len / 2 {
                let other = k + len / 2;
                let (tr, ti) = (re[other] * wr - im[other] * wi, re[other] * wi + im[other] * wr);
                re[other] = re[k] - tr;
                im[other] = im[k] - ti;
                re[k] += tr;
                im[k] += ti;
                (wr, wi) = (wr * step_re - wi * step_im, wr * step_im + wi * step_re);
            }
        }
        len <<= 1;
    }
}

pub fn features(samples: &[f32], progress: &dyn Fn(f64)) -> Features {
    let frames = samples.len() / HOP;
    let window: Vec<f32> = (0..SIZE).map(|i| (0.5 - 0.5 * (TAU * i as f64 / SIZE as f64).cos()) as f32).collect();
    let mut out = Features { flux: [vec![0.0; frames], vec![0.0; frames], vec![0.0; frames]], onset: vec![0.0; frames], rms: vec![0.0; frames], pitch: vec![0.0; frames], body: vec![0.0; frames] };
    let mut previous = vec![0.0f32; SIZE / 2];
    let (mut re, mut im) = (vec![0.0f32; SIZE], vec![0.0f32; SIZE]);
    for frame in 0..frames {
        if frame % 2000 == 0 {
            progress(frame as f64 / frames as f64);
        }
        let start = frame * HOP;
        for i in 0..SIZE {
            re[i] = samples.get(start + i).copied().unwrap_or(0.0) * window[i];
            im[i] = 0.0;
        }
        let block = &samples[start..(start + HOP).min(samples.len())];
        out.rms[frame] = (block.iter().map(|x| x * x).sum::<f32>() / block.len() as f32).sqrt();
        fft(&mut re, &mut im);
        let mut top = (0usize, 0.0f32);
        for bin in 1..SIZE / 2 {
            let magnitude = (re[bin] * re[bin] + im[bin] * im[bin]).sqrt();
            let level = (1.0 + magnitude).ln();
            let band = if bin < 9 { 0 } else if bin < 85 { 1 } else { 2 };
            out.flux[band][frame] += (level - previous[bin]).max(0.0);
            previous[bin] = level;
            if band == 1 {
                out.body[frame] += magnitude;
                if magnitude > top.1 {
                    top = (bin, magnitude);
                }
            }
        }
        out.pitch[frame] = top.0 as f32 * (RATE as f32 / SIZE as f32);
    }
    // 帯ごとに大きさをそろえてから足す。まわりの平均より強い分だけを残す
    let scale: Vec<f32> = out.flux.iter().map(|band| band.iter().sum::<f32>() / frames.max(1) as f32 + 1e-6).collect();
    let sum: Vec<f32> = (0..frames).map(|i| (0..3).map(|b| out.flux[b][i] / scale[b]).sum()).collect();
    let mut running = vec![0.0f64; frames + 1];
    for i in 0..frames {
        running[i + 1] = running[i] + sum[i] as f64;
    }
    for i in 0..frames {
        let (from, to) = (i.saturating_sub(20), (i + 21).min(frames));
        let mean = ((running[to] - running[from]) / (to - from) as f64) as f32;
        out.onset[i] = (sum[i] - mean).max(0.0);
    }
    out
}

/// まわり 30 ミリ秒でいちばん強い所を、立ち上がりとする
pub fn peaks(onset: &[f32]) -> Vec<usize> {
    let mean = onset.iter().sum::<f32>() / onset.len().max(1) as f32;
    (0..onset.len())
        .filter(|&i| {
            let near = &onset[i.saturating_sub(6)..(i + 7).min(onset.len())];
            onset[i] > mean * 2.0 && near.iter().all(|&v| v <= onset[i]) && (i == 0 || onset[i - 1] < onset[i])
        })
        .collect()
}

// 周期 period（秒）のくり返しが、どれだけ含まれるか。返すのは（強さ, 最初の拍の時刻）
fn comb(onset: &[f32], period: f64) -> (f64, f64) {
    let (mut re, mut im) = (0.0f64, 0.0f64);
    let step = TAU * FRAME / period;
    let (sin, cos) = step.sin_cos();
    let (mut x, mut y) = (1.0f64, 0.0f64);
    for &v in onset {
        re += v as f64 * x;
        im += v as f64 * y;
        (x, y) = (x * cos - y * sin, x * sin + y * cos);
    }
    let first = (im.atan2(re) / TAU * period + DELAY).rem_euclid(period);
    ((re * re + im * im).sqrt(), first)
}

/// テンポ（BPM）と、最初の拍の時刻（秒）。70〜200 の間で、100 分の 1 まで求める
pub fn tempo(onset: &[f32]) -> (f64, f64) {
    let n = onset.len();
    let lag_of = |bpm: f64| (60.0 / bpm / FRAME).round() as usize;
    let correlation = |lag: usize| (lag..n).map(|i| onset[i] as f64 * onset[i - lag] as f64).sum::<f64>() / (n - lag).max(1) as f64;
    // 自己相関で大まかに決める。速すぎ・遅すぎの取り違えは、ふつうの曲の速さ（130 前後）を優先して防ぐ
    let coarse = (lag_of(200.0)..=lag_of(70.0).min(n / 2))
        .map(|lag| {
            let bpm = 60.0 / (lag as f64 * FRAME);
            let prior = (-0.5 * ((bpm / 130.0).log2() / 0.7).powi(2)).exp();
            let value = correlation(lag) + 0.5 * correlation((lag * 2).min(n - 1));
            (bpm, value * prior)
        })
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .map_or(120.0, |(bpm, _)| bpm);
    let score = |bpm: f64| [1.0, 2.0, 4.0].iter().map(|k| comb(onset, 60.0 / bpm / k).0).sum::<f64>();
    let refine = |center: f64, width: f64, step: f64| {
        let steps = (width / step).round() as i32;
        (-steps..=steps).map(|i| center + i as f64 * step).map(|bpm| (bpm, score(bpm))).max_by(|a, b| a.1.total_cmp(&b.1)).unwrap().0
    };
    let bpm = refine(refine(coarse, coarse * 0.02, 0.1), 0.1, 0.01);
    let bpm = (bpm * 100.0).round() / 100.0;
    // 拍の頭は、低い音と全体の立ち上がりが強いほうにする（裏拍に合わせないため）
    let period = 60.0 / bpm;
    let first = comb(onset, period / 2.0).1;
    let strength = |from: f64| {
        let mut t = from;
        let mut sum = 0.0;
        while Features::frame(t) < n {
            sum += onset[Features::frame(t)] as f64;
            t += period;
        }
        sum
    };
    let offset = [first, first + period / 2.0].into_iter().max_by(|a, b| strength(*a).total_cmp(&strength(*b))).unwrap();
    (bpm, offset)
}
