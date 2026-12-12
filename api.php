<?php
declare(strict_types=1);

require_once __DIR__ . DIRECTORY_SEPARATOR . 'config.php';

$action = $_GET['action'] ?? $_POST['action'] ?? '';

if ($action === 'stream') {
    handleStreamProxy();
    exit;
}

/**
 * Parallel cURL GET requests returning [key => body|null].
 */
function fetchMultiUrls(array $urls, int $timeout = 8): array
{
    $mh = curl_multi_init();
    $handles = [];
    foreach ($urls as $key => $url) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 4,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_USERAGENT => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Spotifuck/1.0',
            CURLOPT_HTTPHEADER => ['Accept: application/json'],
        ]);
        curl_multi_add_handle($mh, $ch);
        $handles[$key] = $ch;
    }

    $running = null;
    do {
        $status = curl_multi_exec($mh, $running);
        if ($running) {
            curl_multi_select($mh, 0.2);
        }
    } while ($running > 0 && $status === CURLM_OK);

    $results = [];
    foreach ($handles as $key => $ch) {
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $body = curl_multi_getcontent($ch);
        $results[$key] = ($code >= 200 && $code < 300 && is_string($body)) ? $body : null;
        curl_multi_remove_handle($mh, $ch);
        curl_close($ch);
    }
    curl_multi_close($mh);
    return $results;
}

function fetchSingleUrl(string $url, int $timeout = 8): ?string
{
    $res = fetchMultiUrls(['one' => $url], $timeout);
    return $res['one'] ?? null;
}

/**
 * Upgrade Apple artwork resolution from 100x100 to 600x600.
 */
function upgradeAppleCover(string $url): string
{
    if ($url === '')
        return '';
    return preg_replace('#/\d+x\d+bb\.(jpg|png|webp)$#i', '/600x600bb.$1', $url) ?? $url;
}

/**
 * Normalize tracks from iTunes RSS Top Songs feed.
 */
function parseItunesRssTracks(?string $jsonStr, string $regionLabel = 'ID'): array
{
    if (!$jsonStr)
        return [];
    $data = json_decode($jsonStr, true);
    $entries = $data['feed']['entry'] ?? [];
    if (!is_array($entries))
        return [];
    if (isset($entries['id']))
        $entries = [$entries];

    $tracks = [];
    $rank = 1;
    foreach ($entries as $e) {
        $id = (string) ($e['id']['attributes']['im:id'] ?? '');
        $title = trim((string) ($e['im:name']['label'] ?? ''));
        $artist = trim((string) ($e['im:artist']['label'] ?? ''));
        $album = trim((string) ($e['im:collection']['im:name']['label'] ?? $title));
        $genre = trim((string) ($e['category']['attributes']['label'] ?? 'Pop'));

        $imgs = $e['im:image'] ?? [];
        $cover = '';
        if (is_array($imgs) && !empty($imgs)) {
            $last = end($imgs);
            $cover = upgradeAppleCover((string) ($last['label'] ?? ''));
        }

        $preview = '';
        $links = $e['link'] ?? [];
        if (isset($links['attributes']))
            $links = [$links];
        foreach ($links as $lk) {
            $type = $lk['attributes']['type'] ?? '';
            if (str_starts_with($type, 'audio/')) {
                $preview = (string) ($lk['attributes']['href'] ?? '');
                break;
            }
        }
        if ($id === '' || $title === '' || $preview === '')
            continue;

        $tracks[] = [
            'track_key' => 'itunes:' . $id,
            'source' => 'itunes',
            'external_id' => $id,
            'title' => $title,
            'artist' => $artist,
            'album' => $album,
            'cover' => $cover,
            'audio_url' => $preview,
            'stream_url' => makeSignedStreamUrl($preview),
            'duration' => 30,
            'stream_type' => 'preview',
            'genre' => $genre,
            'rank' => $rank,
            'viral_badge' => "Top #{$rank} {$regionLabel}",
        ];
        $rank++;
    }
    return $tracks;
}

/**
 * Fetch regional Top 25 chart with automatic fallback to Apple Marketing Tools RSS + Lookup (needed for KR).
 */
function fetchRegionalChart(string $region, string $genreId = ''): array
{
    $url = $genreId !== ''
        ? "https://itunes.apple.com/{$region}/rss/topsongs/limit=25/genre={$genreId}/json"
        : "https://itunes.apple.com/{$region}/rss/topsongs/limit=25/json";
    $raw = fetchSingleUrl($url, 7);
    $tracks = parseItunesRssTracks($raw, strtoupper($region));
    if (!empty($tracks))
        return $tracks;

    // Fallback: Apple Marketing Tools v2 RSS + batch iTunes lookup
    $v2Raw = fetchSingleUrl("https://rss.marketingtools.apple.com/api/v2/{$region}/music/most-played/25/songs.json", 7);
    if ($v2Raw) {
        $v2Data = json_decode($v2Raw, true);
        $ids = array_values(array_filter(array_map(fn($x) => $x['id'] ?? '', $v2Data['feed']['results'] ?? [])));
        if (!empty($ids)) {
            $lkRaw = fetchSingleUrl('https://itunes.apple.com/lookup?id=' . implode(',', array_slice($ids, 0, 25)) . '&country=ID', 7);
            $lkTracks = parseItunesSearchTracks($lkRaw, 'Top ' . strtoupper($region));
            foreach ($lkTracks as $i => &$t) {
                $t['rank'] = $i + 1;
                $t['viral_badge'] = 'Top #' . ($i + 1) . ' ' . strtoupper($region);
            }
            unset($t);
            if (!empty($lkTracks))
                return $lkTracks;
        }
    }

    if ($region === 'kr') {
        $kpRaw = fetchSingleUrl('https://itunes.apple.com/search?term=' . rawurlencode('kpop hits 2026') . '&country=ID&entity=song&limit=25', 7);
        $kp = parseItunesSearchTracks($kpRaw, 'Top KR');
        foreach ($kp as $i => &$t) {
            $t['rank'] = $i + 1;
        }
        unset($t);
        return $kp;
    }
    return [];
}

/**
 * Normalize tracks from iTunes Search API.
 */
function parseItunesSearchTracks(?string $jsonStr, string $badge = 'Viral Hits'): array
{
    if (!$jsonStr)
        return [];
    $data = json_decode($jsonStr, true);
    $results = $data['results'] ?? [];
    $tracks = [];
    foreach ($results as $r) {
        $id = (string) ($r['trackId'] ?? '');
        $preview = (string) ($r['previewUrl'] ?? '');
        $title = trim((string) ($r['trackName'] ?? ''));
        $artist = trim((string) ($r['artistName'] ?? ''));
        if ($id === '' || $preview === '' || $title === '')
            continue;

        $cover = upgradeAppleCover((string) ($r['artworkUrl100'] ?? ($r['artworkUrl60'] ?? '')));
        $tracks[] = [
            'track_key' => 'itunes:' . $id,
            'source' => 'itunes',
            'external_id' => $id,
            'title' => $title,
            'artist' => $artist,
            'album' => trim((string) ($r['collectionName'] ?? $title)),
            'cover' => $cover,
            'audio_url' => $preview,
            'stream_url' => makeSignedStreamUrl($preview),
            'duration' => 30,
            'stream_type' => 'preview',
            'genre' => trim((string) ($r['primaryGenreName'] ?? 'Pop')),
            'viral_badge' => $badge,
        ];
    }
    return $tracks;
}

/**
 * Normalize tracks from Deezer JSON array.
 */
function parseDeezerTracks(?string $jsonStr, string $badge = 'TikTok Viral'): array
{
    if (!$jsonStr)
        return [];
    $data = json_decode($jsonStr, true);
    $items = $data['data'] ?? [];
    if (!is_array($items))
        return [];

    $tracks = [];
    foreach ($items as $t) {
        $id = (string) ($t['id'] ?? '');
        $preview = (string) ($t['preview'] ?? '');
        $title = trim((string) ($t['title'] ?? ''));
        $artist = trim((string) ($t['artist']['name'] ?? ''));
        if ($id === '' || $preview === '' || $title === '')
            continue;

        $cover = (string) ($t['album']['cover_xl'] ?? $t['album']['cover_big'] ?? $t['album']['cover_medium'] ?? '');
        $tracks[] = [
            'track_key' => 'deezer:' . $id,
            'source' => 'deezer',
            'external_id' => $id,
            'title' => $title,
            'artist' => $artist,
            'album' => trim((string) ($t['album']['title'] ?? $title)),
            'cover' => $cover,
            'audio_url' => $preview,
            'stream_url' => makeSignedStreamUrl($preview, 900),
            'duration' => 30,
            'stream_type' => 'preview',
            'genre' => 'Viral Hits',
            'viral_badge' => $badge,
        ];
    }
    return $tracks;
}

/**
 * Normalize Full-Length tracks from Audius API.
 */
function parseAudiusTracks(?string $jsonStr, string $badge = 'Full Track'): array
{
    if (!$jsonStr)
        return [];
    $data = json_decode($jsonStr, true);
    $items = $data['data'] ?? [];
    if (!is_array($items))
        return [];

    $tracks = [];
    foreach ($items as $t) {
        $id = (string) ($t['id'] ?? '');
        $title = trim((string) ($t['title'] ?? ''));
        $artist = trim((string) ($t['user']['name'] ?? 'Independent Artist'));
        $dur = (int) ($t['duration'] ?? 0);
        if ($id === '' || $title === '' || $dur < 15)
            continue;
        if (isset($t['is_streamable']) && $t['is_streamable'] === false)
            continue;

        $cover = (string) ($t['artwork']['1000x1000'] ?? $t['artwork']['480x480'] ?? $t['artwork']['150x150'] ?? '');
        $rawStream = "https://api.audius.co/v1/tracks/{$id}/stream";
        $tracks[] = [
            'track_key' => 'audius:' . $id,
            'source' => 'audius',
            'external_id' => $id,
            'title' => $title,
            'artist' => $artist,
            'album' => trim((string) ($t['genre'] ?? 'Audius Trending')),
            'cover' => $cover,
            'audio_url' => $rawStream,
            'stream_url' => makeSignedStreamUrl($rawStream, 7200),
            'duration' => $dur,
            'stream_type' => 'full',
            'genre' => trim((string) ($t['genre'] ?? 'Electronic')),
            'viral_badge' => $badge,
        ];
    }
    return $tracks;
}

/**
 * Load local uploaded + built-in fallback tracks.
 */
function getLocalTracks(PDO $pdo, string $query = ''): array
{
    $tracks = [];
    if ($query !== '') {
        $stmt = $pdo->prepare("SELECT * FROM uploaded_tracks WHERE title LIKE ? OR artist LIKE ? OR genre LIKE ? ORDER BY id DESC");
        $like = '%' . $query . '%';
        $stmt->execute([$like, $like, $like]);
    } else {
        $stmt = $pdo->query("SELECT * FROM uploaded_tracks ORDER BY id DESC");
    }
    foreach ($stmt->fetchAll() as $row) {
        $tracks[] = [
            'track_key' => $row['track_key'],
            'source' => 'local',
            'external_id' => (string) $row['id'],
            'title' => $row['title'],
            'artist' => $row['artist'],
            'album' => $row['album'] ?: 'Koleksi Lokal',
            'cover' => $row['cover_path'] ?: '',
            'audio_url' => $row['file_path'],
            'stream_url' => $row['file_path'],
            'duration' => (int) $row['duration'],
            'stream_type' => 'local',
            'genre' => $row['genre'] ?: 'Lokal MP3',
            'viral_badge' => 'Upload Saya',
            'upload_id' => (int) $row['id'],
        ];
    }

    // Add bundled royalty-free instrumental ambient beats if present
    $bundled = [
        [
            'id' => 'midnight_lofi',
            'file' => 'assets/audio/midnight_lofi.wav',
            'title' => 'Midnight Jakarta Lo-Fi',
            'artist' => 'Spotifuck Studio',
            'genre' => 'Lo-Fi Chill',
            'duration' => 36,
        ],
        [
            'id' => 'neon_senja',
            'file' => 'assets/audio/neon_senja.wav',
            'title' => 'Neon Senja Synthwave',
            'artist' => 'Spotifuck Studio',
            'genre' => 'Synth Pop',
            'duration' => 36,
        ],
        [
            'id' => 'pagi_cerah',
            'file' => 'assets/audio/pagi_cerah.wav',
            'title' => 'Pagi Cerah Acoustic Beat',
            'artist' => 'Spotifuck Studio',
            'genre' => 'Ambient Chill',
            'duration' => 36,
        ],
    ];
    foreach ($bundled as $b) {
        $full = BASE_DIR . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $b['file']);
        if (!is_file($full))
            continue;
        if ($query !== '' && stripos($b['title'] . ' ' . $b['artist'] . ' ' . $b['genre'], $query) === false) {
            continue;
        }
        $tracks[] = [
            'track_key' => 'local:' . $b['id'],
            'source' => 'local',
            'external_id' => $b['id'],
            'title' => $b['title'],
            'artist' => $b['artist'],
            'album' => 'Spotifuck Original Chill',
            'cover' => '',
            'audio_url' => $b['file'],
            'stream_url' => $b['file'],
            'duration' => $b['duration'],
            'stream_type' => 'local',
            'genre' => $b['genre'],
            'viral_badge' => 'Studio Beat',
        ];
    }
    return $tracks;
}

/**
 * Re-sign stored track stream URLs on cached or DB rows.
 */
function hydrateTrackStreamUrl(array $track): array
{
    $src = $track['source'] ?? '';
    if ($src === 'local') {
        $track['stream_url'] = $track['audio_url'] ?? '';
        return $track;
    }
    $audioUrl = (string) ($track['audio_url'] ?? '');
    if ($src === 'audius' && !empty($track['external_id'])) {
        $audioUrl = 'https://api.audius.co/v1/tracks/' . $track['external_id'] . '/stream';
        $track['audio_url'] = $audioUrl;
    }
    if ($audioUrl !== '') {
        $ttl = $src === 'deezer' ? 900 : 7200;
        $track['stream_url'] = makeSignedStreamUrl($audioUrl, $ttl);
    }
    return $track;
}

function hydrateTracksList(array $list): array
{
    return array_map('hydrateTrackStreamUrl', $list);
}

/**
 * Range-aware same-origin audio stream proxy (HMAC protected, allowlisted CDNs).
 */
function handleStreamProxy(): void
{
    $u = (string) ($_GET['u'] ?? '');
    $exp = (int) ($_GET['exp'] ?? 0);
    $sig = (string) ($_GET['sig'] ?? '');

    $remoteUrl = verifySignedStreamUrl($u, $exp, $sig);
    if ($remoteUrl === null) {
        http_response_code(403);
        header('Content-Type: text/plain');
        echo 'Stream token invalid or expired.';
        exit;
    }

    @set_time_limit(0);
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }

    $reqHeaders = [
        'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) Spotifuck/1.0',
    ];
    if (!empty($_SERVER['HTTP_RANGE'])) {
        $reqHeaders[] = 'Range: ' . $_SERVER['HTTP_RANGE'];
    }

    $statusCode = 200;
    $respHeaders = [];
    $headersSent = false;

    $ch = curl_init($remoteUrl);
    curl_setopt_array($ch, [
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 5,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 0,
        CURLOPT_BUFFERSIZE => 65536,
        CURLOPT_HTTPHEADER => $reqHeaders,
        CURLOPT_HEADERFUNCTION => function ($curl, $headerLine) use (&$statusCode, &$respHeaders) {
            $len = strlen($headerLine);
            $trimmed = trim($headerLine);
            if ($trimmed === '')
                return $len;

            if (stripos($trimmed, 'HTTP/') === 0) {
                if (preg_match('#^HTTP/\S+\s+(\d+)#', $trimmed, $m)) {
                    $statusCode = (int) $m[1];
                }
                $respHeaders = [];
                return $len;
            }
            $colon = strpos($trimmed, ':');
            if ($colon !== false) {
                $name = strtolower(trim(substr($trimmed, 0, $colon)));
                $val = trim(substr($trimmed, $colon + 1));
                $respHeaders[$name] = $val;
            }
            return $len;
        },
        CURLOPT_WRITEFUNCTION => function ($curl, $chunk) use (&$headersSent, &$statusCode, &$respHeaders, $remoteUrl) {
            if (!$headersSent) {
                $headersSent = true;
                http_response_code($statusCode >= 200 && $statusCode < 400 ? $statusCode : 200);
                $ct = $respHeaders['content-type'] ?? 'audio/mpeg';
                if ($ct === 'audio/x-m4p' || str_contains($remoteUrl, '.m4a')) {
                    $ct = 'audio/mp4';
                }
                header('Content-Type: ' . $ct);
                header('Access-Control-Allow-Origin: *');
                header('Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges');
                header('Accept-Ranges: ' . ($respHeaders['accept-ranges'] ?? 'bytes'));
                if (!empty($respHeaders['content-length'])) {
                    header('Content-Length: ' . $respHeaders['content-length']);
                }
                if (!empty($respHeaders['content-range'])) {
                    header('Content-Range: ' . $respHeaders['content-range']);
                }
                header('Cache-Control: public, max-age=1800');
            }
            echo $chunk;
            @flush();
            if (connection_aborted()) {
                return 0;
            }
            return strlen($chunk);
        },
    ]);

    $ok = curl_exec($ch);
    $errNo = curl_errno($ch);
    curl_close($ch);

    if (!$headersSent && ($ok === false || $errNo !== 0)) {
        http_response_code(502);
        header('Content-Type: text/plain');
        echo 'Upstream audio error.';
    }
    exit;
}

// ---------- API ROUTER ----------
$dbInfo = getDB();
$pdo = $dbInfo['pdo'];

switch ($action) {
    case 'health':
        jsonResponse([
            'ok' => true,
            'driver' => $dbInfo['driver'],
            'time' => date('c'),
        ]);
        break;

    case 'home':
        $region = strtolower(preg_replace('/[^a-z]/i', '', $_GET['region'] ?? 'id'));
        if (!in_array($region, ['id', 'us', 'kr', 'jp', 'gb'], true)) {
            $region = 'id';
        }
        $forceRefresh = !empty($_GET['refresh']);
        $cacheKey = "home_{$region}_" . date('Ymd');
        $cached = $forceRefresh ? null : cacheGet($cacheKey, 270); // 4.5 mins (keeps Deezer previews fresh)

        if ($cached === null) {
            // Daily rotating Indonesian Viral queries so discovery stays fresh daily
            $dailyPool = ['Bernadya', 'Tulus', 'Mahalini', 'Hindia', 'Nadhif Basalamah', 'Juicy Luicy', 'Tiara Andini', 'Sal Priadi', 'Ghea Indrawari'];
            $idx = (int) date('z') % count($dailyPool);
            $qIndo = $dailyPool[$idx] . ' ' . $dailyPool[($idx + 3) % count($dailyPool)];

            $urls = [
                'rss' => "https://itunes.apple.com/{$region}/rss/topsongs/limit=25/json",
                'indo_pop' => "https://itunes.apple.com/search?term=" . rawurlencode('lagu viral indonesia populer') . "&country=ID&entity=song&limit=14",
                'indo_artist' => "https://itunes.apple.com/search?term=" . rawurlencode($dailyPool[$idx]) . "&country=ID&entity=song&limit=10",
                'dz_search' => "https://api.deezer.com/search/playlist?q=" . rawurlencode('viral indonesia tiktok') . "&limit=2",
                'dz_global' => "https://api.deezer.com/chart/0/tracks?limit=15",
                'audius' => "https://api.audius.co/v1/tracks/trending?limit=16",
            ];
            $raw = fetchMultiUrls($urls, 8);

            $topChart = parseItunesRssTracks($raw['rss'], strtoupper($region));
            if (empty($topChart)) {
                $topChart = fetchRegionalChart($region);
            }
            $indoHits = array_merge(
                parseItunesSearchTracks($raw['indo_artist'], 'Indo Hits'),
                parseItunesSearchTracks($raw['indo_pop'], 'Pop Viral')
            );

            // Deduplicate Indo Hits
            $seen = [];
            $uniqueIndo = [];
            foreach ($indoHits as $t) {
                $k = strtolower($t['title'] . '|' . $t['artist']);
                if (isset($seen[$k]))
                    continue;
                $seen[$k] = true;
                $uniqueIndo[] = $t;
            }

            // Fetch tracks from top Indonesian TikTok Viral Deezer playlist
            $tiktokViral = [];
            if (!empty($raw['dz_search'])) {
                $plData = json_decode($raw['dz_search'], true);
                $plId = $plData['data'][0]['id'] ?? null;
                if ($plId) {
                    $plRaw = fetchSingleUrl("https://api.deezer.com/playlist/{$plId}/tracks?limit=18", 6);
                    $tiktokViral = parseDeezerTracks($plRaw, 'TikTok Viral');
                }
            }
            if (empty($tiktokViral)) {
                $tiktokViral = parseDeezerTracks($raw['dz_global'], 'Global Viral');
            }

            $globalBuzz = parseDeezerTracks($raw['dz_global'], 'Global Chart');
            $fullTracks = parseAudiusTracks($raw['audius'], 'Full Track');

            $hero = $topChart[0] ?? ($uniqueIndo[0] ?? ($tiktokViral[0] ?? ($fullTracks[0] ?? null)));

            $cached = [
                'ok' => true,
                'region' => strtoupper($region),
                'updated_at' => date('H:i'),
                'hero' => $hero,
                'top_chart' => $topChart,
                'tiktok_viral' => $tiktokViral,
                'indo_hits' => array_slice($uniqueIndo, 0, 16),
                'global_buzz' => $globalBuzz,
                'full_tracks' => $fullTracks,
            ];
            if (!empty($topChart) || !empty($tiktokViral) || !empty($fullTracks)) {
                cacheSet($cacheKey, $cached);
            }
        } else {
            // Re-sign stream URLs cleanly in case secret/exp changed
            if (!empty($cached['hero']))
                $cached['hero'] = hydrateTrackStreamUrl($cached['hero']);
            $cached['top_chart'] = hydrateTracksList($cached['top_chart'] ?? []);
            $cached['tiktok_viral'] = hydrateTracksList($cached['tiktok_viral'] ?? []);
            $cached['indo_hits'] = hydrateTracksList($cached['indo_hits'] ?? []);
            $cached['global_buzz'] = hydrateTracksList($cached['global_buzz'] ?? []);
            $cached['full_tracks'] = hydrateTracksList($cached['full_tracks'] ?? []);
        }

        $cached['local_tracks'] = getLocalTracks($pdo);
        if (empty($cached['hero']) && !empty($cached['local_tracks'])) {
            $cached['hero'] = $cached['local_tracks'][0];
        }
        jsonResponse($cached);
        break;

    case 'chart':
        $region = strtolower(preg_replace('/[^a-z]/i', '', $_GET['region'] ?? 'id'));
        $genreId = preg_replace('/[^0-9]/', '', $_GET['genre'] ?? '');
        if (!in_array($region, ['id', 'us', 'kr', 'jp', 'gb'], true))
            $region = 'id';
        $cacheKey = "chart_{$region}_{$genreId}";
        $tracks = cacheGet($cacheKey, 600);
        if ($tracks === null) {
            $tracks = fetchRegionalChart($region, $genreId);
            if (!empty($tracks))
                cacheSet($cacheKey, $tracks);
        } else {
            $tracks = hydrateTracksList($tracks);
        }
        jsonResponse(['ok' => true, 'region' => strtoupper($region), 'tracks' => $tracks]);
        break;

    case 'full_tracks':
        $genre = trim((string) ($_GET['genre'] ?? ''));
        $q = trim((string) ($_GET['q'] ?? ''));
        $cacheKey = 'audius_' . md5($genre . '|' . $q);
        $tracks = cacheGet($cacheKey, 480);
        if ($tracks === null) {
            if ($q !== '') {
                $url = 'https://api.audius.co/v1/tracks/search?query=' . rawurlencode($q) . '&limit=24';
            } elseif ($genre !== '') {
                $url = 'https://api.audius.co/v1/tracks/trending?genre=' . rawurlencode($genre) . '&limit=24';
            } else {
                $url = 'https://api.audius.co/v1/tracks/trending?limit=24';
            }
            $raw = fetchSingleUrl($url, 8);
            $tracks = parseAudiusTracks($raw, 'Full Track');
            if (!empty($tracks))
                cacheSet($cacheKey, $tracks);
        } else {
            $tracks = hydrateTracksList($tracks);
        }
        jsonResponse(['ok' => true, 'tracks' => $tracks]);
        break;

    case 'search':
        $q = trim((string) ($_GET['q'] ?? ''));
        $mode = trim((string) ($_GET['mode'] ?? 'all'));
        if ($q === '') {
            jsonResponse(['ok' => true, 'official' => [], 'full' => [], 'local' => []]);
        }

        $localMatches = getLocalTracks($pdo, $q);
        $cacheKey = 'search_' . md5(strtolower($q) . '|' . $mode);
        $cached = cacheGet($cacheKey, 240);

        if ($cached === null) {
            $urls = [];
            if ($mode !== 'full') {
                $urls['itunes'] = 'https://itunes.apple.com/search?term=' . rawurlencode($q) . '&country=ID&entity=song&limit=20';
                $urls['deezer'] = 'https://api.deezer.com/search?q=' . rawurlencode($q) . '&limit=12';
            }
            if ($mode !== 'official') {
                $urls['audius'] = 'https://api.audius.co/v1/tracks/search?query=' . rawurlencode($q) . '&limit=16';
            }
            $raw = fetchMultiUrls($urls, 8);

            $official = array_merge(
                parseItunesSearchTracks($raw['itunes'] ?? null, 'Official'),
                parseDeezerTracks($raw['deezer'] ?? null, 'Deezer')
            );
            // Deduplicate official results by normalized title+artist
            $seen = [];
            $deduped = [];
            foreach ($official as $t) {
                $k = preg_replace('/[^a-z0-9]/', '', strtolower($t['title'] . $t['artist']));
                if (isset($seen[$k]))
                    continue;
                $seen[$k] = true;
                $deduped[] = $t;
            }
            $full = parseAudiusTracks($raw['audius'] ?? null, 'Full Track');

            $cached = ['official' => $deduped, 'full' => $full];
            cacheSet($cacheKey, $cached);
        } else {
            $cached['official'] = hydrateTracksList($cached['official'] ?? []);
            $cached['full'] = hydrateTracksList($cached['full'] ?? []);
        }

        jsonResponse([
            'ok' => true,
            'query' => $q,
            'official' => $cached['official'],
            'full' => $cached['full'],
            'local' => $localMatches,
        ]);
        break;

    case 'resolve_stream':
        $source = trim((string) ($_GET['source'] ?? ''));
        $extId = trim((string) ($_GET['external_id'] ?? ''));
        $fallback = trim((string) ($_GET['fallback_url'] ?? ''));
        $resolvedUrl = '';

        if ($source === 'local') {
            jsonResponse(['ok' => true, 'stream_url' => $fallback]);
        } elseif ($source === 'deezer' && $extId !== '') {
            $raw = fetchSingleUrl('https://api.deezer.com/track/' . rawurlencode($extId), 6);
            $d = $raw ? json_decode($raw, true) : null;
            $resolvedUrl = (string) ($d['preview'] ?? '');
        } elseif ($source === 'itunes' && $extId !== '') {
            $raw = fetchSingleUrl('https://itunes.apple.com/lookup?id=' . rawurlencode($extId) . '&country=ID', 6);
            $d = $raw ? json_decode($raw, true) : null;
            $resolvedUrl = (string) ($d['results'][0]['previewUrl'] ?? '');
        } elseif ($source === 'audius' && $extId !== '') {
            $resolvedUrl = 'https://api.audius.co/v1/tracks/' . rawurlencode($extId) . '/stream';
        }

        if ($resolvedUrl === '' && $fallback !== '' && preg_match('#^https?://#i', $fallback)) {
            $host = parse_url($fallback, PHP_URL_HOST) ?: '';
            if (isAllowedAudioHost($host)) {
                $resolvedUrl = $fallback;
            }
        }

        if ($resolvedUrl === '') {
            jsonResponse(['ok' => false, 'error' => 'Gagal memuat sumber audio lagu ini.'], 404);
        }
        $ttl = $source === 'deezer' ? 900 : 7200;
        jsonResponse([
            'ok' => true,
            'audio_url' => $resolvedUrl,
            'stream_url' => makeSignedStreamUrl($resolvedUrl, $ttl),
        ]);
        break;

    case 'lyrics':
        $title = trim((string) ($_GET['title'] ?? ''));
        $artist = trim((string) ($_GET['artist'] ?? ''));
        $manualQ = trim((string) ($_GET['q'] ?? ''));
        if ($title === '' && $manualQ === '') {
            jsonResponse(['ok' => false, 'error' => 'Judul lagu kosong']);
        }
        // Clean noise tokens like "(feat. ...)", "[Official ...]", "- Single"
        $cleanTitle = preg_replace('/\s*[\(\[](?:feat\.?|ft\.?|with|official|remix|live|acoustic|remaster).*?[\)\]]/i', '', $title);
        $cleanTitle = trim(preg_replace('/\s+-\s+(single|ep|remastered.*)$/i', '', (string) $cleanTitle));
        $cleanArtist = trim((string) preg_replace('/[,&].*$/', '', $artist));

        $cacheKey = 'lrc_' . md5(strtolower($manualQ !== '' ? $manualQ : ($cleanTitle . '|' . $cleanArtist)));
        $cached = cacheGet($cacheKey, 86400 * 7);
        if ($cached !== null) {
            jsonResponse($cached);
        }

        $q = $manualQ !== '' ? $manualQ : trim($cleanArtist . ' ' . $cleanTitle);
        $raw = fetchSingleUrl('https://lrclib.net/api/search?q=' . rawurlencode($q), 7);
        $items = $raw ? json_decode($raw, true) : [];
        if ((!is_array($items) || empty($items)) && $cleanTitle !== '' && $manualQ === '') {
            $raw2 = fetchSingleUrl('https://lrclib.net/api/search?track_name=' . rawurlencode($cleanTitle), 7);
            $items = $raw2 ? json_decode($raw2, true) : [];
        }

        $best = null;
        if (is_array($items)) {
            foreach ($items as $it) {
                if (!empty($it['syncedLyrics'])) {
                    $best = $it;
                    break;
                }
            }
            if ($best === null && !empty($items[0])) {
                $best = $items[0];
            }
        }

        $resp = [
            'ok' => $best !== null,
            'trackName' => $best['trackName'] ?? $cleanTitle,
            'artistName' => $best['artistName'] ?? $artist,
            'syncedLyrics' => $best['syncedLyrics'] ?? '',
            'plainLyrics' => $best['plainLyrics'] ?? '',
        ];
        cacheSet($cacheKey, $resp);
        jsonResponse($resp);
        break;

    case 'library':
        $favs = hydrateTracksList($pdo->query("SELECT * FROM favorites ORDER BY id DESC")->fetchAll());
        $playlists = $pdo->query("SELECT * FROM playlists ORDER BY id ASC")->fetchAll();
        foreach ($playlists as &$pl) {
            $st = $pdo->prepare("SELECT * FROM playlist_tracks WHERE playlist_id = ? ORDER BY id DESC");
            $st->execute([$pl['id']]);
            $pl['tracks'] = hydrateTracksList($st->fetchAll());
            $pl['track_count'] = count($pl['tracks']);
        }
        unset($pl);

        $history = hydrateTracksList($pdo->query("SELECT * FROM play_history ORDER BY id DESC LIMIT 40")->fetchAll());
        $uploads = getLocalTracks($pdo);

        $today = date('Y-m-d');
        $stDay = $pdo->prepare("SELECT * FROM daily_stats WHERE stat_date = ?");
        $stDay->execute([$today]);
        $todayStats = $stDay->fetch() ?: ['stat_date' => $today, 'plays_count' => 0, 'seconds_listened' => 0];

        jsonResponse([
            'ok' => true,
            'favorites' => $favs,
            'playlists' => $playlists,
            'history' => $history,
            'uploads' => $uploads,
            'today_stats' => $todayStats,
        ]);
        break;

    case 'toggle_favorite':
        $input = json_decode((string) file_get_contents('php://input'), true) ?: $_POST;
        $track = $input['track'] ?? null;
        if (!is_array($track) || empty($track['track_key'])) {
            jsonResponse(['ok' => false, 'error' => 'Data lagu tidak valid'], 400);
        }
        $key = (string) $track['track_key'];
        $chk = $pdo->prepare("SELECT id FROM favorites WHERE track_key = ?");
        $chk->execute([$key]);
        if ($chk->fetch()) {
            $del = $pdo->prepare("DELETE FROM favorites WHERE track_key = ?");
            $del->execute([$key]);
            jsonResponse(['ok' => true, 'favorited' => false]);
        } else {
            $ins = $pdo->prepare("INSERT INTO favorites (track_key, source, external_id, title, artist, album, cover, audio_url, duration, stream_type, genre) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $ins->execute([
                $key,
                (string) ($track['source'] ?? 'itunes'),
                (string) ($track['external_id'] ?? ''),
                mb_substr((string) ($track['title'] ?? ''), 0, 250),
                mb_substr((string) ($track['artist'] ?? ''), 0, 250),
                mb_substr((string) ($track['album'] ?? ''), 0, 250),
                (string) ($track['cover'] ?? ''),
                (string) ($track['audio_url'] ?? ''),
                (int) ($track['duration'] ?? 30),
                (string) ($track['stream_type'] ?? 'preview'),
                mb_substr((string) ($track['genre'] ?? ''), 0, 100),
            ]);
            jsonResponse(['ok' => true, 'favorited' => true]);
        }
        break;

    case 'create_playlist':
        $input = json_decode((string) file_get_contents('php://input'), true) ?: $_POST;
        $name = trim((string) ($input['name'] ?? ''));
        $desc = trim((string) ($input['description'] ?? ''));
        $emoji = trim((string) ($input['emoji'] ?? '🎵')) ?: '🎵';
        $accent = trim((string) ($input['accent'] ?? '#ff3d71')) ?: '#ff3d71';
        if ($name === '') {
            jsonResponse(['ok' => false, 'error' => 'Nama playlist tidak boleh kosong'], 400);
        }
        $st = $pdo->prepare("INSERT INTO playlists (name, description, emoji, accent) VALUES (?, ?, ?, ?)");
        $st->execute([mb_substr($name, 0, 150), mb_substr($desc, 0, 250), mb_substr($emoji, 0, 8), mb_substr($accent, 0, 24)]);
        $id = (int) $pdo->lastInsertId();
        jsonResponse(['ok' => true, 'playlist' => ['id' => $id, 'name' => $name, 'description' => $desc, 'emoji' => $emoji, 'accent' => $accent, 'tracks' => [], 'track_count' => 0]]);
        break;

    case 'delete_playlist':
        $input = json_decode((string) file_get_contents('php://input'), true) ?: $_POST;
        $id = (int) ($input['playlist_id'] ?? 0);
        if ($id <= 0)
            jsonResponse(['ok' => false, 'error' => 'ID playlist tidak valid'], 400);
        $pdo->prepare("DELETE FROM playlist_tracks WHERE playlist_id = ?")->execute([$id]);
        $pdo->prepare("DELETE FROM playlists WHERE id = ?")->execute([$id]);
        jsonResponse(['ok' => true]);
        break;

    case 'rename_playlist':
        $input = json_decode((string) file_get_contents('php://input'), true) ?: $_POST;
        $id = (int) ($input['playlist_id'] ?? 0);
        $name = trim((string) ($input['name'] ?? ''));
        $desc = trim((string) ($input['description'] ?? ''));
        $emoji = trim((string) ($input['emoji'] ?? '🎵')) ?: '🎵';
        $accent = trim((string) ($input['accent'] ?? '#ff3d71')) ?: '#ff3d71';
        if ($id <= 0 || $name === '') {
            jsonResponse(['ok' => false, 'error' => 'Data playlist tidak valid'], 400);
        }
        $st = $pdo->prepare("UPDATE playlists SET name = ?, description = ?, emoji = ?, accent = ? WHERE id = ?");
        $st->execute([mb_substr($name, 0, 150), mb_substr($desc, 0, 250), mb_substr($emoji, 0, 8), mb_substr($accent, 0, 24), $id]);
        jsonResponse(['ok' => true]);
        break;

    case 'clear_history':
        $pdo->exec("DELETE FROM play_history");
        jsonResponse(['ok' => true]);
        break;

    case 'add_to_playlist':
        $input = json_decode((string) file_get_contents('php://input'), true) ?: $_POST;
        $plId = (int) ($input['playlist_id'] ?? 0);
        $track = $input['track'] ?? null;
        if ($plId <= 0 || !is_array($track) || empty($track['track_key'])) {
            jsonResponse(['ok' => false, 'error' => 'Data tidak lengkap'], 400);
        }
        $chk = $pdo->prepare("SELECT id FROM playlist_tracks WHERE playlist_id = ? AND track_key = ?");
        $chk->execute([$plId, (string) $track['track_key']]);
        if ($chk->fetch()) {
            jsonResponse(['ok' => true, 'already' => true]);
        }
        $ins = $pdo->prepare("INSERT INTO playlist_tracks (playlist_id, track_key, source, external_id, title, artist, album, cover, audio_url, duration, stream_type, genre) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $ins->execute([
            $plId,
            (string) $track['track_key'],
            (string) ($track['source'] ?? 'itunes'),
            (string) ($track['external_id'] ?? ''),
            mb_substr((string) ($track['title'] ?? ''), 0, 250),
            mb_substr((string) ($track['artist'] ?? ''), 0, 250),
            mb_substr((string) ($track['album'] ?? ''), 0, 250),
            (string) ($track['cover'] ?? ''),
            (string) ($track['audio_url'] ?? ''),
            (int) ($track['duration'] ?? 30),
            (string) ($track['stream_type'] ?? 'preview'),
            mb_substr((string) ($track['genre'] ?? ''), 0, 100),
        ]);
        jsonResponse(['ok' => true, 'already' => false]);
        break;

    case 'remove_from_playlist':
        $input = json_decode((string) file_get_contents('php://input'), true) ?: $_POST;
        $plId = (int) ($input['playlist_id'] ?? 0);
        $trackKey = (string) ($input['track_key'] ?? '');
        $pdo->prepare("DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_key = ?")->execute([$plId, $trackKey]);
        jsonResponse(['ok' => true]);
        break;

    case 'record_play':
        $input = json_decode((string) file_get_contents('php://input'), true) ?: $_POST;
        $track = $input['track'] ?? null;
        $addSeconds = max(0, min(600, (int) ($input['seconds'] ?? 0)));
        $today = date('Y-m-d');

        // Update daily stats
        $st = $pdo->prepare("SELECT stat_date FROM daily_stats WHERE stat_date = ?");
        $st->execute([$today]);
        if ($st->fetch()) {
            $incPlay = is_array($track) ? 1 : 0;
            $upd = $pdo->prepare("UPDATE daily_stats SET plays_count = plays_count + ?, seconds_listened = seconds_listened + ? WHERE stat_date = ?");
            $upd->execute([$incPlay, $addSeconds, $today]);
        } else {
            $incPlay = is_array($track) ? 1 : 0;
            $ins = $pdo->prepare("INSERT INTO daily_stats (stat_date, plays_count, seconds_listened) VALUES (?, ?, ?)");
            $ins->execute([$today, $incPlay, $addSeconds]);
        }

        if (is_array($track) && !empty($track['track_key'])) {
            $key = (string) $track['track_key'];
            $pdo->prepare("DELETE FROM play_history WHERE track_key = ?")->execute([$key]);
            $ins = $pdo->prepare("INSERT INTO play_history (track_key, source, external_id, title, artist, album, cover, audio_url, duration, stream_type, genre) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $ins->execute([
                $key,
                (string) ($track['source'] ?? 'itunes'),
                (string) ($track['external_id'] ?? ''),
                mb_substr((string) ($track['title'] ?? ''), 0, 250),
                mb_substr((string) ($track['artist'] ?? ''), 0, 250),
                mb_substr((string) ($track['album'] ?? ''), 0, 250),
                (string) ($track['cover'] ?? ''),
                (string) ($track['audio_url'] ?? ''),
                (int) ($track['duration'] ?? 30),
                (string) ($track['stream_type'] ?? 'preview'),
                mb_substr((string) ($track['genre'] ?? ''), 0, 100),
            ]);
        }

        $stDay = $pdo->prepare("SELECT * FROM daily_stats WHERE stat_date = ?");
        $stDay->execute([$today]);
        jsonResponse(['ok' => true, 'today_stats' => $stDay->fetch()]);
        break;

    case 'upload_track':
        if (empty($_FILES['audio']) || $_FILES['audio']['error'] !== UPLOAD_ERR_OK) {
            jsonResponse(['ok' => false, 'error' => 'File audio tidak ditemukan atau gagal diupload.'], 400);
        }
        $audioFile = $_FILES['audio'];
        if ($audioFile['size'] > 40 * 1024 * 1024) {
            jsonResponse(['ok' => false, 'error' => 'Ukuran maksimal audio adalah 40MB.'], 400);
        }
        $ext = strtolower(pathinfo($audioFile['name'], PATHINFO_EXTENSION));
        $allowedExt = ['mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac', 'webm'];
        if (!in_array($ext, $allowedExt, true)) {
            jsonResponse(['ok' => false, 'error' => 'Format audio harus MP3, WAV, M4A, OGG, AAC, atau FLAC.'], 400);
        }

        $finfo = finfo_open(FILEINFO_MIME_TYPE);
        $mime = finfo_file($finfo, $audioFile['tmp_name']) ?: '';
        finfo_close($finfo);
        if (!str_starts_with($mime, 'audio/') && !str_starts_with($mime, 'video/webm') && $mime !== 'application/octet-stream' && $mime !== 'video/mp4') {
            jsonResponse(['ok' => false, 'error' => 'Tipe MIME file tidak dikenali sebagai audio (' . $mime . ').'], 400);
        }

        $baseName = 'track_' . date('Ymd_His') . '_' . bin2hex(random_bytes(4));
        $destRel = 'uploads/' . $baseName . '.' . $ext;
        $destAbs = BASE_DIR . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $destRel);
        if (!move_uploaded_file($audioFile['tmp_name'], $destAbs)) {
            jsonResponse(['ok' => false, 'error' => 'Gagal menyimpan file ke server.'], 500);
        }

        $coverRel = '';
        if (!empty($_FILES['cover']) && $_FILES['cover']['error'] === UPLOAD_ERR_OK) {
            $cExt = strtolower(pathinfo($_FILES['cover']['name'], PATHINFO_EXTENSION));
            if (in_array($cExt, ['jpg', 'jpeg', 'png', 'webp'], true) && $_FILES['cover']['size'] <= 5 * 1024 * 1024) {
                $coverRel = 'uploads/' . $baseName . '_cover.' . $cExt;
                $coverAbs = BASE_DIR . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $coverRel);
                if (!move_uploaded_file($_FILES['cover']['tmp_name'], $coverAbs)) {
                    $coverRel = '';
                }
            }
        }

        $rawName = pathinfo($audioFile['name'], PATHINFO_FILENAME);
        $title = trim((string) ($_POST['title'] ?? '')) ?: $rawName;
        $artist = trim((string) ($_POST['artist'] ?? '')) ?: 'Artis Lokal';
        $album = trim((string) ($_POST['album'] ?? '')) ?: 'Koleksi Saya';
        $genre = trim((string) ($_POST['genre'] ?? '')) ?: 'Lokal MP3';
        $duration = max(0, (int) ($_POST['duration'] ?? 0));
        $trackKey = 'local:up_' . bin2hex(random_bytes(6));

        $ins = $pdo->prepare("INSERT INTO uploaded_tracks (track_key, title, artist, album, genre, file_path, cover_path, duration, file_size) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $ins->execute([$trackKey, mb_substr($title, 0, 250), mb_substr($artist, 0, 250), mb_substr($album, 0, 250), mb_substr($genre, 0, 100), $destRel, $coverRel, $duration, (int) $audioFile['size']]);
        $upId = (int) $pdo->lastInsertId();

        jsonResponse([
            'ok' => true,
            'track' => [
                'track_key' => $trackKey,
                'source' => 'local',
                'external_id' => (string) $upId,
                'upload_id' => $upId,
                'title' => $title,
                'artist' => $artist,
                'album' => $album,
                'cover' => $coverRel,
                'audio_url' => $destRel,
                'stream_url' => $destRel,
                'duration' => $duration,
                'stream_type' => 'local',
                'genre' => $genre,
                'viral_badge' => 'Upload Saya',
            ],
        ]);
        break;

    case 'delete_upload':
        $input = json_decode((string) file_get_contents('php://input'), true) ?: $_POST;
        $upId = (int) ($input['upload_id'] ?? 0);
        $st = $pdo->prepare("SELECT * FROM uploaded_tracks WHERE id = ?");
        $st->execute([$upId]);
        $row = $st->fetch();
        if (!$row)
            jsonResponse(['ok' => false, 'error' => 'Lagu tidak ditemukan'], 404);

        foreach (['file_path', 'cover_path'] as $col) {
            if (!empty($row[$col])) {
                $abs = BASE_DIR . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $row[$col]);
                if (is_file($abs) && str_starts_with(realpath($abs) ?: '', realpath(UPLOAD_DIR) ?: '')) {
                    @unlink($abs);
                }
            }
        }
        $pdo->prepare("DELETE FROM uploaded_tracks WHERE id = ?")->execute([$upId]);
        $pdo->prepare("DELETE FROM favorites WHERE track_key = ?")->execute([$row['track_key']]);
        $pdo->prepare("DELETE FROM playlist_tracks WHERE track_key = ?")->execute([$row['track_key']]);
        jsonResponse(['ok' => true]);
        break;

    default:
        jsonResponse(['ok' => false, 'error' => 'Unknown API action'], 400);
}
