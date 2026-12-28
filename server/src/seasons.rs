//! 歌詞から、曲が入る季節を決める。言葉の一覧は、曲名の判定（アプリ側）と同じ seasons.json を使う。
//! 決まりは docs/seasonal-spec.md の「歌詞の判定」。結果は曲の一覧に付けて配り、歌詞そのものは配らない。

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;
use std::sync::{LazyLock, Mutex};
use std::time::SystemTime;

use serde::Deserialize;

use crate::api::AppState;
use crate::models::Track;
use crate::{database, lyrics};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Dictionary {
    lyrics: Rules,
    seasons: Vec<SeasonWords>,
    month_names: Vec<Vec<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Rules {
    min_score: f32,
    credits: Vec<String>,
    season_scene: Vec<String>,
    simile: Vec<String>,
    simile_end: Vec<String>,
    idioms: Vec<String>,
    never_rival: Vec<String>,
}

#[derive(Deserialize)]
struct SeasonWords {
    id: String,
    group: String,
    strong: Vec<String>,
    #[serde(default)]
    vague: Vec<String>,
    weak: Vec<String>,
    #[serde(default)]
    skip: Vec<String>,
    months: Vec<usize>,
    lyrics: Option<LyricWords>,
}

#[derive(Deserialize)]
struct LyricWords {
    name: Option<String>,
    #[serde(default)]
    scene: Vec<String>,
    #[serde(default)]
    related: Vec<String>,
}

struct Season {
    id: String,
    group: String,
    /// 1 つで季節と言える言葉（確かな言葉・あいまいな言葉・月の名前）。関連語は除く
    main: Vec<Word>,
    /// `main` のうち、ほかの季節の判定で「別の季節の言葉」として数えるもの（確かな言葉だけ）
    strong: Vec<Word>,
    /// それだけでは季節と言えない言葉。まとまりごとに 1 回だけ数える
    related: Vec<Vec<Word>>,
    scene: Vec<Word>,
    skip: Vec<String>,
    /// 歌詞で判定する季節か（バレンタインは、恋や愛がほとんどの曲に出るので判定しない）
    judged: bool,
    rival: bool,
}

struct Judge {
    min_score: f32,
    credits: Vec<String>,
    simile: Vec<Word>,
    simile_end: Vec<String>,
    idioms: Vec<String>,
    seasons: Vec<Season>,
}

/// 比べるために、全角の英数字と大文字・小文字をそろえる。
/// shortcut: 半角カナとアクセント記号はそろえない（歌詞ではまれ。当たらない曲が出たら unicode-normalization を足す）
fn normalize(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            '\u{ff01}'..='\u{ff5e}' => char::from_u32(c as u32 - 0xfee0).unwrap_or(c),
            '\u{3000}' => ' ',
            _ => c,
        })
        .flat_map(char::to_lowercase)
        .collect()
}

/// `[春|夏]の[風|空]` のような書き方を、すべての組み合わせに広げる
fn expand(pattern: &str) -> Vec<String> {
    let Some((before, rest)) = pattern.split_once('[') else { return vec![pattern.to_owned()] };
    let (choices, after) = rest.split_once(']').expect("seasons.json の [ ] が閉じていない");
    let tails = expand(after);
    choices.split('|').flat_map(|choice| tails.iter().map(move |tail| format!("{before}{choice}{tail}"))).collect()
}

/// 1 つの言葉。ラテン文字の言葉は単語の区切りで比べ、末尾の `*` は語尾の変化を許す。ほかの言葉は、そのまま含まれるかで比べる
struct Word {
    text: String,
    stem: bool,
    latin: bool,
}

const GAP: [char; 4] = [' ', '\'', '’', '-'];

impl Word {
    fn new(raw: &str) -> Self {
        let raw = normalize(raw);
        let text = raw.trim_end_matches('*').to_owned();
        let latin = text.chars().all(|c| GAP.contains(&c) || c.is_alphanumeric() && c < '\u{250}');
        Self { stem: raw.ends_with('*'), text, latin }
    }

    fn is_in(&self, line: &str) -> bool {
        if !self.latin {
            return line.contains(&self.text);
        }
        let first = self.text.split(' ').next().unwrap_or_default();
        line.match_indices(first).any(|(at, _)| !line[..at].ends_with(char::is_alphanumeric) && self.ends_at_boundary(&line[at..]))
    }

    fn ends_at_boundary(&self, mut rest: &str) -> bool {
        for (index, part) in self.text.split(' ').enumerate() {
            if index > 0 {
                let next = rest.trim_start_matches(GAP);
                if next.len() == rest.len() {
                    return false;
                }
                rest = next;
            }
            let Some(next) = rest.strip_prefix(part) else { return false };
            rest = next;
        }
        if self.stem {
            rest = rest.trim_start_matches(char::is_alphabetic);
        }
        !rest.starts_with(char::is_alphanumeric)
    }
}

static JUDGE: LazyLock<Judge> = LazyLock::new(|| {
    let json = include_str!("../../apps/desktop/src/screens/seasonDictionary/seasons.json");
    Judge::new(serde_json::from_str(json).expect("seasons.json を読めない"))
});

impl Judge {
    fn new(dictionary: Dictionary) -> Self {
        let Dictionary { lyrics: rules, seasons, month_names } = dictionary;
        let words = |patterns: &[String]| patterns.iter().flat_map(|p| expand(p)).map(|w| Word::new(&w)).collect::<Vec<_>>();
        let concept = |words: &str| words.split('|').map(Word::new).collect::<Vec<_>>();
        let seasons = seasons
            .into_iter()
            .map(|season| {
                let judged = season.lyrics.is_some();
                let lyrics = season.lyrics.unwrap_or(LyricWords { name: None, scene: vec![], related: vec![] });
                let strong: Vec<&String> =
                    season.strong.iter().chain(season.months.iter().flat_map(|month| &month_names[month - 1])).collect();
                let (related, main): (Vec<&String>, Vec<&String>) =
                    strong.iter().copied().chain(&season.vague).partition(|word| lyrics.related.contains(word));
                let mut scene = lyrics.scene.clone();
                if let Some(name) = &lyrics.name {
                    scene.extend(rules.season_scene.iter().map(|pattern| pattern.replace("{name}", name)));
                }
                Season {
                    main: main.iter().map(|word| Word::new(word)).collect(),
                    strong: strong.iter().filter(|word| !lyrics.related.contains(word)).map(|word| Word::new(word)).collect(),
                    related: season.weak.iter().chain(related).map(|words| concept(words)).collect(),
                    scene: words(&scene),
                    skip: season.skip.iter().map(|word| normalize(word)).collect(),
                    judged,
                    rival: !rules.never_rival.contains(&season.id),
                    id: season.id,
                    group: season.group,
                }
            })
            .collect();
        Self {
            min_score: rules.min_score,
            credits: rules.credits.iter().map(|word| normalize(word)).collect(),
            simile: words(&rules.simile),
            simile_end: rules.simile_end,
            idioms: rules.idioms.iter().flat_map(|p| expand(p)).map(|word| normalize(&word)).collect(),
            seasons,
        }
    }

    /// 歌詞の行。時刻（`[00:12.34]`）と作詞・作曲などの行を除き、季節の意味ではない言い回しを消す
    fn lines(&self, text: &str) -> Vec<String> {
        text.lines()
            .map(|line| normalize(strip_brackets(line).trim()))
            .filter(|line| !line.is_empty() && !self.is_credit(line))
            .map(|line| self.idioms.iter().fold(line, |line, idiom| line.replace(idiom.as_str(), " ")))
            .collect()
    }

    fn is_credit(&self, line: &str) -> bool {
        self.credits.iter().any(|word| {
            line.strip_prefix(word.as_str()).is_some_and(|rest| {
                let rest = rest.trim_start();
                rest.strip_prefix("by").unwrap_or(rest).trim_start().starts_with([':', '・', '/'])
            })
        })
    }

    fn is_simile(&self, line: &str) -> bool {
        self.simile.iter().any(|word| word.is_in(line)) || self.simile_end.iter().any(|end| line.ends_with(end.as_str()))
    }

    fn seasons_of(&self, text: &str) -> Vec<String> {
        let lines = self.lines(text);
        // 「〜のように」のたとえの行は、季節の話ではないので数えない
        let plain: BTreeSet<usize> = (0..lines.len()).filter(|&at| !self.is_simile(&lines[at])).collect();
        self.seasons
            .iter()
            .filter(|season| season.judged && self.score(season, &lines, &plain) >= self.min_score)
            .map(|season| season.id.clone())
            .collect()
    }

    fn score(&self, season: &Season, lines: &[String], plain: &BTreeSet<usize>) -> f32 {
        let own = season.without_skipped(lines);
        let found: Vec<(&Word, BTreeSet<usize>)> =
            season.main.iter().map(|word| (word, lines_with(word, &own))).filter(|(_, at)| !at.is_empty()).collect();
        // 季節の言葉が出る行。同じ行の繰り返しは 1 行と数える
        let used: BTreeSet<usize> = found.iter().flat_map(|(_, at)| at).copied().filter(|at| plain.contains(at)).collect();
        let distinct = used.iter().map(|&at| &lines[at]).collect::<BTreeSet<_>>().len();
        if distinct == 0 {
            return 0.0;
        }
        let rival = self.seasons.iter().filter(|other| other.rival && other.group != season.group);
        if rival.map(|other| other.strong_lines(lines)).max().unwrap_or(0) >= distinct {
            return 0.0;
        }
        // いつもより長い言葉と一緒に出る言葉（「春風」の中の「春」）は、別の種類と数えない
        let kinds = found
            .iter()
            .filter(|(word, at)| {
                !found.iter().any(|(other, others)| other.text != word.text && other.text.contains(&word.text) && at.is_subset(others))
            })
            .count();
        let related = season.related.iter().filter(|words| words.iter().any(|word| own.iter().any(|line| word.is_in(line)))).count();
        let scene = season.scene.iter().any(|phrase| used.iter().any(|&at| phrase.is_in(&lines[at])));
        distinct.min(3) as f32 + kinds.min(3) as f32 + related.min(2) as f32 * 0.5 + f32::from(u8::from(scene))
    }
}

impl Season {
    fn without_skipped(&self, lines: &[String]) -> Vec<String> {
        lines.iter().map(|line| self.skip.iter().fold(line.clone(), |line, word| line.replace(word.as_str(), " "))).collect()
    }

    fn strong_lines(&self, lines: &[String]) -> usize {
        let own = self.without_skipped(lines);
        let at: BTreeSet<usize> = self.strong.iter().flat_map(|word| lines_with(word, &own)).collect();
        at.iter().map(|&at| &lines[at]).collect::<BTreeSet<_>>().len()
    }
}

fn lines_with(word: &Word, lines: &[String]) -> BTreeSet<usize> {
    lines.iter().enumerate().filter(|(_, line)| word.is_in(line)).map(|(at, _)| at).collect()
}

fn strip_brackets(line: &str) -> String {
    let mut out = String::new();
    let mut rest = line;
    while let Some((before, after)) = rest.split_once('[') {
        let Some((_, tail)) = after.split_once(']') else { break };
        out.push_str(before);
        rest = tail;
    }
    out + rest
}

/// 歌詞の出どころの状態。これが同じなら、前に決めた季節をそのまま使う
#[derive(PartialEq)]
struct Stamp {
    files: [Option<SystemTime>; 3],
    edited: Option<String>,
}

// 曲の ID → 決めた季節。サーバーを動かし直すと消え、次に一覧を返すときに決め直す
static DECIDED: LazyLock<Mutex<HashMap<String, (Stamp, Vec<String>)>>> = LazyLock::new(Mutex::default);

/// 曲の一覧に、歌詞で入る季節を付ける。歌詞が変わっていない曲は、前に決めた結果を使う
pub fn attach(state: &AppState, tracks: &mut [Track]) -> Result<(), crate::error::ApiError> {
    let edited: BTreeMap<String, String> = lyrics::edited_texts(&database::open(&state.database_path)?)?;
    let modified = |path: &str| std::fs::metadata(state.music.file_path(path).ok()?).ok()?.modified().ok();
    for track in tracks.iter_mut().filter(|track| !track.source_missing) {
        let source = &track.source_path;
        let beside = |extension: &str| Path::new(source).with_extension(extension).to_str().and_then(modified);
        let stamp = Stamp { files: [modified(source), beside("lrc"), beside("txt")], edited: edited.get(&track.id).cloned() };
        let known = DECIDED.lock().unwrap().get(&track.id).filter(|(old, _)| *old == stamp).map(|(_, seasons)| seasons.clone());
        track.lyric_seasons = known.unwrap_or_else(|| {
            // 歌詞を読めない曲は、歌詞の無い曲と同じに扱う（一覧は返す）
            let text = stamp.edited.clone().or_else(|| lyrics::from_files(&state.music, source).ok().flatten());
            let seasons = text.map(|text| JUDGE.seasons_of(&text)).unwrap_or_default();
            DECIDED.lock().unwrap().insert(track.id.clone(), (stamp, seasons.clone()));
            seasons
        });
    }
    Ok(())
}

/// 起動のあと、全曲の季節を裏で決めておく（最初に一覧を開く人を待たせないため）
pub fn warm_up(state: AppState) {
    std::thread::spawn(move || {
        let result = database::list(&state.database_path, None, u32::MAX, 0).and_then(|(mut tracks, _)| attach(&state, &mut tracks));
        if let Err(error) = result {
            eprintln!("歌詞から季節を決められませんでした: {error:?}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seasons(text: &str) -> Vec<String> {
        JUDGE.seasons_of(text)
    }

    // 歌詞は、すべてこのテストのために書いた架空のもの
    #[test]
    fn 行の数と言葉の種類と場面の言い回しで決める() {
        assert!(seasons("夏の匂いがする\nいつもの道").is_empty(), "1 行だけでは入れない");
        assert_eq!(seasons("夏の匂いがする\nもうすぐ夏が終わる"), ["summer"]);
        assert_eq!(seasons("夏に会おう\n花火を見よう"), ["summer"]);
        assert!(seasons("海へ行こう\n海を見よう\n海は広い\n海が光る").is_empty(), "海だけでは夏にしない");
        assert_eq!(seasons("傘をひらく\n雨の音\n傘をとじる"), ["rainy"]);
        assert!(seasons("恋をした\n好きだよ\n愛してる\nチョコレート").is_empty(), "バレンタインは歌詞で決めない");
    }

    #[test]
    fn たとえと決まった言い回しと繰り返しは数えない() {
        assert!(seasons("花火のように笑う\n夏みたいな声\nまるで真夏").is_empty());
        assert!(seasons("春夏秋冬をこえて\n言葉の雨が続く\n涙の雨の中\n悲しみの海で").is_empty());
        assert!(seasons("雨が続く\n雨が続く\n雨が続く").is_empty(), "同じ行は 1 行");
        assert!(seasons("[00:01.00]作詞：夏 花火\n[00:02.00]夏を待つ").is_empty(), "作詞者の名前は数えない");
    }

    #[test]
    fn ほかの季節の行のほうが多ければ入れない() {
        assert_eq!(seasons("冬の朝\n冬の空\n夏の朝"), ["winter"]);
        assert!(seasons("冬の朝\n冬の空\n夏の朝\n夏の空").is_empty());
    }

    #[test]
    fn 英語は単語の区切りで比べる() {
        assert!(Word::new("snow*").is_in("it's snowing"));
        assert!(!Word::new("ring").is_in("string"));
        assert!(Word::new("falling snow").is_in("the falling-snow"));
        assert!(!Word::new("falling snow").is_in("falling snowflakes"));
        assert_eq!(normalize("ＳＮＯＷ　Ｍａｎ"), "snow man");
        assert_eq!(expand("[夏|冬]の[|白い]朝"), ["夏の朝", "夏の白い朝", "冬の朝", "冬の白い朝"]);
    }

    #[test]
    fn 歌詞を編集すると季節も決め直す() {
        let (_dir, music, state) = crate::uploads::tests::workspace();
        let file = music.join("歌.wav");
        std::fs::write(&file, crate::uploads::tests::silent_wav(1)).unwrap();
        std::fs::write(music.join("歌.lrc"), "[00:01.00]夏に会おう\n[00:02.00]花火を見よう").unwrap();
        let track = database::upsert(&state.database_path, "歌.wav", &crate::metadata::read(&file).unwrap(), None).unwrap();
        let listed = || {
            let (mut tracks, _) = database::list(&state.database_path, None, 10, 0).unwrap();
            attach(&state, &mut tracks).unwrap();
            tracks.remove(0).lyric_seasons
        };
        assert_eq!(listed(), ["summer"]);
        database::open(&state.database_path).unwrap()
            .execute("INSERT INTO track_lyrics(track_id, text) VALUES (?1, '冬の朝' || char(10) || '雪が降る')", [&track.id]).unwrap();
        assert_eq!(listed(), ["winter"]);
    }
}
