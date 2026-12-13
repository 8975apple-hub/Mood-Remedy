
/*======================= 필요한 프로그램 =======================*/
const express = require("express");
const OpenAI = require("openai");
require("dotenv").config();

/*======================= 서버 기본 설정 =======================*/
const app = express();

const client = new OpenAI({
    baseURL: "https://gpt-gw.daegu.ac.kr/v1",
    apiKey: process.env.OPENAI_API_KEY
});

app.use(express.json());
app.use(express.static(__dirname));

// 이전 추천곡 저장
let recommendedSongs = [];


/*======================= 로마자 표기 정리 =======================*/
function normalizeRomaji(text) {
    return String(text || "")
        .replace(/[āáàâä]/gi, "a")
        .replace(/[ēéèêë]/gi, "e")
        .replace(/[īíìîï]/gi, "i")
        .replace(/[ōóòôö]/gi, "o")
        .replace(/[ūúùûü]/gi, "u");
}


/*======================= 음악 제목 비교 =======================*/
function cleanText(text) {
    return normalizeRomaji(text)
        .toLowerCase()
        .replace(/[^a-z0-9가-힣ぁ-ゖァ-ヺ一-龯々ー]/gi, "");
}

function getSongKey(song) {
    return cleanText(song.title + song.artist);
}


/*======================= 멜론 HTML 정리 =======================*/
function cleanMelonHtml(text) {
    return String(text || "")
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]*>/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}


/*======================= 멜론 음악 검색 =======================*/
async function searchMelonSongIds(keyword) {

    try {
        let searchURL =
            "https://www.melon.com/search/song/index.htm?section=all&searchGnbYn=Y&kkoSpl=N&kkoDpType=RESULT&q=" +
            encodeURIComponent(keyword);

        let response = await fetch(searchURL, {
            headers: {
                "User-Agent": "Mozilla/5.0",
                "Referer": "https://www.melon.com/"
            }
        });

        if (!response.ok) {
            console.log("멜론 검색 오류:", response.status);
            return [];
        }

        let html = await response.text();
        let songIds = [];

        //======================= 곡 번호 가져오기 =======================
        let idPattern = /goSongDetail\s*\(\s*['"]?(\d+)['"]?\s*\)/g;
        let match;

        while ((match = idPattern.exec(html)) !== null) {
            if (!songIds.includes(match[1])) {
                songIds.push(match[1]);
            }

            if (songIds.length === 5) {
                break;
            }
        }

        console.log("멜론 검색 결과:", keyword, songIds);

        return songIds;

    } catch (error) {
        console.log("멜론 검색 오류:", error.message);
        return [];
    }
}


/*======================= 멜론 곡 상세정보 가져오기 =======================*/
async function getMelonSongDetail(songId) {

    try {
        let detailURL =
            "https://www.melon.com/song/detail.htm?songId=" + songId;

        let response = await fetch(detailURL, {
            headers: {
                "User-Agent": "Mozilla/5.0",
                "Referer": "https://www.melon.com/"
            }
        });

        if (!response.ok) {
            console.log("멜론 상세정보 오류:", response.status);
            return null;
        }

        let html = await response.text();

        //======================= 노래 제목 가져오기 =======================
        let titleMatch = html.match(
            /<div class=["'][^"']*\bsong_name\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
        );

        let title = "";

        if (titleMatch) {
            let titleHtml = titleMatch[1];

            titleHtml = titleHtml.replace(
                /<strong[^>]*>[\s\S]*?<\/strong>/i,
                ""
            );

            title = cleanMelonHtml(titleHtml);
        }

        //======================= 가수 이름 가져오기 =======================
        let artistMatch = html.match(
            /<div class=["'][^"']*\bartist\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
        );

        let artist = "";

        if (artistMatch) {
            artist = cleanMelonHtml(artistMatch[1]);
        }

        //======================= 앨범 표지 가져오기 =======================
        let artworkUrl = "";

        let thumbMatch = html.match(
            /<div class=["'][^"']*\bthumb\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
        );

        if (thumbMatch) {
            let imgMatch = thumbMatch[1].match(/<img\b[^>]*>/i);

            if (imgMatch) {
                let imgTag = imgMatch[0];

                // 지연 로딩 이미지 주소 확인
                let imageMatch = imgTag.match(
                    /(?:data-original|data-src|data-lazy-src)\s*=\s*["']([^"']+)["']/i
                );

                // 일반 이미지 주소 확인
                if (!imageMatch) {
                    imageMatch = imgTag.match(
                        /\bsrc\s*=\s*["']([^"']+)["']/i
                    );
                }

                if (imageMatch) {
                    artworkUrl = imageMatch[1];
                }
            }
        }

        //======================= 기본 이미지 주소 확인 =======================
        if (!artworkUrl) {
            let metaMatch = html.match(
                /<meta(?=[^>]*property=["']og:image["'])[^>]*>/i
            );

            if (metaMatch) {
                let contentMatch = metaMatch[0].match(
                    /content=["']([^"']+)["']/i
                );

                if (contentMatch) {
                    artworkUrl = contentMatch[1];
                }
            }
        }

        //======================= 이미지 주소 정리 =======================
        if (artworkUrl.startsWith("//")) {
            artworkUrl = "https:" + artworkUrl;
        }
        else if (artworkUrl.startsWith("/")) {
            artworkUrl = "https://www.melon.com" + artworkUrl;
        }

        console.log(
            "멜론 상세정보:",
            title,
            artist,
            artworkUrl
        );

        return {
            title: title,
            artist: artist,
            artworkUrl: artworkUrl
        };

    } catch (error) {
        console.log("멜론 상세정보 오류:", error.message);
        return null;
    }
}


/*======================= 멜론 음악 비교 =======================*/
function isMelonMatch(melonText, wantedText) {
    let melon = cleanText(melonText);
    let wanted = cleanText(wantedText);

    if (!melon || !wanted) {
        return false;
    }

    if (melon === wanted) {
        return true;
    }

    if (
        melon.length >= 2 &&
        wanted.length >= 2 &&
        (melon.includes(wanted) || wanted.includes(melon))
    ) {
        return true;
    }

    return false;
}


/*======================= 멜론 이미지 주소 정리 =======================*/
function cleanMelonImage(imageUrl) {
    if (!imageUrl) {
        return "";
    }

    try {
        let image = new URL(imageUrl);

        if (image.protocol !== "https:" && image.protocol !== "http:") {
            return "";
        }

        if (image.protocol === "http:") {
            image.protocol = "https:";
        }

        return image.toString();

    } catch (error) {
        return "";
    }
}


/*======================= 멜론 검색어 만들기 =======================*/
function makeMelonSearchKeywords(song, country) {

    let searchKeywords = [];

    //======================= 검색어 중복 방지 =======================
    function addKeyword(title, artist) {

        title = normalizeRomaji(title);
        artist = normalizeRomaji(artist);

        let keyword = [title, artist]
            .filter(function(item) {
                return item;
            })
            .join(" ")
            .trim();

        if (!keyword) {
            return;
        }

        let keywordKey = cleanText(keyword);

        let alreadyExists = searchKeywords.some(function(item) {
            return cleanText(item) === keywordKey;
        });

        if (!alreadyExists) {
            searchKeywords.push(keyword);
        }
    }

    //======================= J-POP 로마자 검색 =======================
    if (country === "jpop") {

        console.log(
            "일본어 원문:",
            song.title,
            song.artist
        );

        console.log(
            "일본어 로마자:",
            song.romajiTitle,
            song.romajiArtist
        );

        // 1. 로마자 제목 + 로마자 가수
        addKeyword(
            song.romajiTitle,
            song.romajiArtist
        );

        // 2. 로마자 제목 + 일본어 원문 가수
        addKeyword(
            song.romajiTitle,
            song.artist
        );

        // 3. 일본어 원문 제목 + 로마자 가수
        addKeyword(
            song.title,
            song.romajiArtist
        );

        // 4. 일본어 원문 제목 + 일본어 원문 가수
        addKeyword(
            song.title,
            song.artist
        );

        // 5. 로마자 제목만 검색
        addKeyword(
            song.romajiTitle,
            ""
        );

        // 6. 일본어 원문 제목만 검색
        addKeyword(
            song.title,
            ""
        );

    } else {

        //======================= 기존 음악 검색 =======================
        addKeyword(
            song.title,
            song.artist
        );

        addKeyword(
            song.title,
            ""
        );
    }

    return searchKeywords;
}


/*======================= 멜론에서 음악 확인하기 =======================*/
async function getMusicInfo(song, country) {

    try {

        //======================= 검색어 만들기 =======================
        let searchKeywords = makeMelonSearchKeywords(
            song,
            country
        );

        //======================= 검색어별 음악 검색 =======================
        for (let j = 0; j < searchKeywords.length; j++) {

            console.log(
                "멜론 검색 시도:",
                searchKeywords[j]
            );

            let songIds = await searchMelonSongIds(
                searchKeywords[j]
            );

            if (songIds.length === 0) {
                continue;
            }

            //======================= 곡 상세정보 확인 =======================
            for (let i = 0; i < songIds.length; i++) {

                let melonSong = await getMelonSongDetail(
                    songIds[i]
                );

                if (!melonSong) {
                    continue;
                }

                //======================= 제목 비교 대상 만들기 =======================
                let wantedTitles = [
                    song.title,
                    song.romajiTitle
                ].filter(function(item) {
                    return item;
                });

                //======================= 가수 비교 대상 만들기 =======================
                let wantedArtists = [
                    song.artist,
                    song.romajiArtist
                ].filter(function(item) {
                    return item;
                });

                //======================= 제목 일치 확인 =======================
                let titleMatch = wantedTitles.some(function(item) {
                    return isMelonMatch(
                        melonSong.title,
                        item
                    );
                });

                //======================= 가수 일치 확인 =======================
                let artistMatch = wantedArtists.some(function(item) {
                    return isMelonMatch(
                        melonSong.artist,
                        item
                    );
                });

                //======================= 앨범 이미지 확인 =======================
                let artworkUrl = cleanMelonImage(
                    melonSong.artworkUrl
                );

                //======================= 최종 음악 확인 =======================
                if (titleMatch && artistMatch && artworkUrl !== "") {

                    console.log(
                        "멜론 앨범 표지 확인:",
                        melonSong.title,
                        melonSong.artist
                    );

                    return {
                        title: melonSong.title,
                        artist: melonSong.artist,
                        artworkUrl: artworkUrl
                    };
                }
            }
        }

        //======================= 검색 실패 =======================
        console.log(
            "멜론에서 일치하는 음악을 찾지 못함:",
            song.title,
            song.artist
        );

        return null;

    } catch (error) {
        console.log("멜론 음악 검색 오류:", error.message);
        return null;
    }
}


/*======================= AI 응답 가져오기 =======================*/
function getResponseText(response) {
    if (response.output_text) {
        return response.output_text.trim();
    }

    let answer = "";

    if (Array.isArray(response.output)) {
        for (let i = 0; i < response.output.length; i++) {
            let item = response.output[i];

            if (Array.isArray(item.content)) {
                for (let j = 0; j < item.content.length; j++) {
                    if (item.content[j].text) {
                        answer += item.content[j].text;
                    }
                }
            }
        }
    }

    return answer.trim();
}


/*======================= 음악 추천 =======================*/
app.post("/recommend", async function(req, res) {

    const { activity, mood, country, genre } = req.body;

    const clientExcludedSongs = Array.isArray(req.body.excludedSongs)
        ? req.body.excludedSongs
        : [];

    //======================= 선택 항목 확인 =======================
    if (!activity || !mood || !country || !genre) {
        return res.status(400).json({
            error: "모든 항목을 선택해주세요."
        });
    }

    //======================= 나라 이름 변경 =======================
    const countryNames = {
        kpop: "한국 K-POP",
        jpop: "일본 J-POP",
        pop: "영미권 영어 POP",
        mix: "여러 나라의 음악"
    };

    //======================= 장르 이름 변경 =======================
    const genreNames = {
        "발라드": "발라드",
        "댄스": "댄스",
        "힙합": "힙합 / 랩",
        "R&B": "R&B / 소울",
        "어쿠스틱": "인디 / 어쿠스틱",
        "밴드": "록 / 밴드"
    };

    let countryName = countryNames[country] || country;
    let genreName = genreNames[genre] || genre;

    //======================= 나라별 제목 및 가수 표기 규칙 =======================
    let languageRule =
        "곡 제목과 가수 이름은 실제 발매된 공식 원문 표기를 그대로 사용해.";

    if (country === "pop") {
        languageRule =
            "영미권에서 발매된 영어 가사의 POP만 추천해. 곡 제목과 가수 이름은 반드시 공식 영어 표기로 작성해. 한국어 번역이나 한글 발음 표기는 절대 사용하지 마. romajiTitle과 romajiArtist는 빈 문자열로 작성해.";
    }
    else if (country === "jpop") {
        languageRule =
            "일본 음악만 추천해. title과 artist에는 실제 발매된 공식 일본어 표기를 그대로 사용해. romajiTitle과 romajiArtist에는 멜론 검색을 위한 로마자 표기를 작성해. 로마자는 Hepburn 방식에 가깝게 작성하되 장음 기호(ō, ū 등)는 사용하지 말고 일반 알파벳으로 작성해. 가수 이름도 일본어 원문과 로마자 표기를 각각 작성해. 일본어 원문을 임의로 번역하거나 한글로 음차하지 마.";
    }
    else if (country === "kpop") {
        languageRule =
            "한국 음악만 추천해. 곡 제목과 가수 이름은 실제 발매된 공식 표기를 그대로 사용해. romajiTitle과 romajiArtist는 빈 문자열로 작성해.";
    }
    else {
        languageRule =
            "여러 나라의 음악을 추천해. 각 곡의 공식 제목과 가수 이름을 사용해. romajiTitle과 romajiArtist는 빈 문자열로 작성해.";
    }

    //======================= 이전 추천곡 확인 =======================
    let allExcludedSongs = recommendedSongs.concat(clientExcludedSongs);
    let excludedKeys = new Set();
    let excludedText = [];

    for (let i = 0; i < allExcludedSongs.length; i++) {
        let song = allExcludedSongs[i];

        if (!song.title || !song.artist) {
            continue;
        }

        let songKey = getSongKey(song);

        if (!excludedKeys.has(songKey)) {
            excludedKeys.add(songKey);
            excludedText.push(song.title + " - " + song.artist);
        }
    }

    try {

        //======================= AI 음악 추천 요청 =======================
        const response = await client.responses.create({
            model: "gpt-6-sol",
            input: `

너는 전문 음악 추천 서비스의 AI야.

사용자의 선택에 맞는 실제 발매된 음악을 정확히 3곡 추천해줘.

[사용자 선택]
현재 활동: ${activity}
현재 기분: ${mood}
선택한 나라: ${countryName}
선택한 장르: ${genreName}

[추천 규칙]
1. 선택한 나라의 음악만 추천해.
2. 선택한 장르를 반드시 지켜줘.
3. POP은 영어 가사의 영미권 POP만 추천해.
4. MIX를 선택한 경우에만 여러 나라의 음악을 추천해.
5. 실제 발매된 음악만 추천해.
6. 곡 제목이나 가수를 만들어내지 마.
7. 이전에 추천한 곡은 다시 추천하지 마.
8. 서로 다른 음악을 정확히 3곡 추천해.

[곡 제목 및 가수 표기 규칙]
${languageRule}

1. 실제 발매된 곡의 공식 제목을 그대로 사용해.
2. 가수 이름도 공식 표기를 그대로 사용해.
3. 제목과 가수 이름을 임의로 번역하지 마.
4. 원문의 대소문자와 철자를 변경하지 마.
5. J-POP은 일본어 원문과 검색용 로마자를 각각 제공해.
6. 로마자는 멜론 검색에 사용할 수 있도록 일반 알파벳으로 작성해.
7. J-POP의 romajiTitle과 romajiArtist는 반드시 채워줘.
8. J-POP이 아닌 경우 romajiTitle과 romajiArtist는 빈 문자열로 작성해.

[이전 추천곡]
${excludedText.length > 0 ? excludedText.join("\n") : "없음"}

[출력 규칙]
1. 노래 제목과 가수 이름만 작성해.
2. 추천 이유나 설명은 작성하지 마.
3. 정확히 3곡만 작성해.
4. JSON 형식 외의 문장은 작성하지 마.
5. title과 artist는 화면 표시용이야.
6. romajiTitle과 romajiArtist는 검색용이야.

{
    "songs": [
        {
            "title": "Official Japanese Song Title",
            "artist": "Official Japanese Artist Name",
            "romajiTitle": "Romanized Song Title",
            "romajiArtist": "Romanized Artist Name"
        },
        {
            "title": "Official Japanese Song Title",
            "artist": "Official Japanese Artist Name",
            "romajiTitle": "Romanized Song Title",
            "romajiArtist": "Romanized Artist Name"
        },
        {
            "title": "Official Japanese Song Title",
            "artist": "Official Japanese Artist Name",
            "romajiTitle": "Romanized Song Title",
            "romajiArtist": "Romanized Artist Name"
        }
    ]
}

            `
        });

        //======================= AI 응답 확인 =======================
        let answer = getResponseText(response);
        console.log("AI 응답:", answer);

        let firstBrace = answer.indexOf("{");
        let lastBrace = answer.lastIndexOf("}");

        if (firstBrace === -1 || lastBrace === -1) {
            throw new Error("AI 응답 형식이 올바르지 않습니다.");
        }

        let aiResult = JSON.parse(
            answer.substring(firstBrace, lastBrace + 1)
        );

        if (!Array.isArray(aiResult.songs)) {
            throw new Error("추천 음악 목록을 가져오지 못했습니다.");
        }

        //======================= 추천곡 중복 확인 =======================
        let songs = [];

        for (let i = 0; i < aiResult.songs.length; i++) {

            let song = {
                title: String(aiResult.songs[i].title || "").trim(),
                artist: String(aiResult.songs[i].artist || "").trim(),
                romajiTitle: String(aiResult.songs[i].romajiTitle || "").trim(),
                romajiArtist: String(aiResult.songs[i].romajiArtist || "").trim()
            };

            let songKey = getSongKey(song);

            // 제목과 가수가 없는 음악 제외
            if (!song.title || !song.artist) {
                continue;
            }

            //======================= POP 한글 및 일본어 표기 제외 =======================
            if (
                country === "pop" &&
                /[가-힣ㄱ-ㅎㅏ-ㅣぁ-ゖァ-ヺ一-龯]/.test(song.title + song.artist)
            ) {
                continue;
            }

            //======================= 이전에 추천한 음악 제외 =======================
            if (excludedKeys.has(songKey)) {
                continue;
            }

            //======================= 현재 추천 목록 중복 확인 =======================
            if (songs.some(function(item) {
                return getSongKey(item) === songKey;
            })) {
                continue;
            }

            songs.push(song);

            if (songs.length === 3) {
                break;
            }
        }

        //======================= 추천곡 확인 =======================
        if (songs.length !== 3) {
            throw new Error(
                "새로운 음악 3곡을 찾지 못했습니다. 다시 추천해주세요."
            );
        }

        //======================= 추천곡 저장 =======================
        recommendedSongs = recommendedSongs.concat(songs);
        recommendedSongs = recommendedSongs.slice(-60);

        //======================= 멜론에서 음악 검색 =======================
        let finalSongs = [];
        let imageCount = 0;

        for (let i = 0; i < songs.length; i++) {

            console.log(
                "음악 추천:",
                songs[i].title,
                songs[i].artist
            );

            //======================= 일본어 로마자 검색 정보 =======================
            if (country === "jpop") {
                console.log(
                    "로마자 검색 정보:",
                    songs[i].romajiTitle,
                    songs[i].romajiArtist
                );
            }

            let musicInfo = await getMusicInfo(
                songs[i],
                country
            );

            //======================= 앨범 표지 확인 =======================
            let artworkUrl = "";

            if (musicInfo !== null) {
                artworkUrl = musicInfo.artworkUrl;
                imageCount++;
            }

            //======================= 추천 음악 결과 저장 =======================
            finalSongs.push({
                title: songs[i].title,
                artist: songs[i].artist,
                artworkUrl: artworkUrl
            });
        }

        //======================= 추천 결과 확인 =======================
        console.log("최종 추천곡 개수:", finalSongs.length);
        console.log("앨범 표지 확인 개수:", imageCount);
        console.log("최종 추천곡:", finalSongs);

        //======================= 추천 결과 전달 =======================
        res.json({
            message: "당신의 선택에 맞는 음악을 추천했어요!",
            songs: finalSongs
        });

    } catch (error) {

        //======================= 오류 확인 =======================
        console.log("음악 추천 오류:", error.message);

        res.status(500).json({
            error: error.message || "음악 추천에 실패했습니다."
        });
    }
});


/*======================= 서버 실행 =======================*/
app.listen(3001, function() {
    console.log("Mood Remedy 서버 실행 중!");
    console.log("http://localhost:3001/Mood_Remedy.html");
});
