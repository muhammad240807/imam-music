<?php
declare(strict_types=1);

define('APP_NAME', 'Spotifuck');
define('BASE_DIR', __DIR__);
define('DATA_DIR', BASE_DIR . DIRECTORY_SEPARATOR . 'data');
define('CACHE_DIR', BASE_DIR . DIRECTORY_SEPARATOR . 'cache');
define('UPLOAD_DIR', BASE_DIR . DIRECTORY_SEPARATOR . 'uploads');
define('AUDIO_ASSET_DIR', BASE_DIR . DIRECTORY_SEPARATOR . 'assets' . DIRECTORY_SEPARATOR . 'audio');

foreach ([DATA_DIR, CACHE_DIR, UPLOAD_DIR, AUDIO_ASSET_DIR] as $dir) {
    if (!is_dir($dir)) {
        @mkdir($dir, 0775, true);
    }
}

/**
 * Return persistent HMAC secret for signed stream proxy URLs.
 */
function getStreamSecret(): string
{
    $secretFile = DATA_DIR . DIRECTORY_SEPARATOR . '.secret';
    if (is_file($secretFile)) {
        $val = trim((string) @file_get_contents($secretFile));
        if ($val !== '') {
            return $val;
        }
    }
    $val = bin2hex(random_bytes(32));
    @file_put_contents($secretFile, $val);
    return $val;
}

/**
 * Validate external host against trusted audio CDNs.
 */
function isAllowedAudioHost(string $host): bool
{
    $host = strtolower(trim($host));
    if ($host === '')
        return false;
    $exact = [
        'audio-ssl.itunes.apple.com',
        'api.audius.co',
        'audius.co',
    ];
    if (in_array($host, $exact, true))
        return true;
    $suffixes = [
        '.itunes.apple.com',
        '.mzstatic.com',
        '.dzcdn.net',
        '.audius.co',
        '.r2.cloudflarestorage.com',
    ];
    foreach ($suffixes as $suf) {
        if (str_ends_with($host, $suf))
            return true;
    }
    return false;
}

/**
 * Sign a remote stream URL for stateless same-origin audio playback.
 */
function makeSignedStreamUrl(string $remoteUrl, int $ttl = 7200): string
{
    if ($remoteUrl === '' || !preg_match('#^https?://#i', $remoteUrl)) {
        return $remoteUrl;
    }
    $exp = time() + $ttl;
    $payload = $remoteUrl . '|' . $exp;
    $sig = hash_hmac('sha256', $payload, getStreamSecret());
    return 'api.php?action=stream&u=' . rawurlencode(base64_encode($remoteUrl)) . '&exp=' . $exp . '&sig=' . $sig;
}

/**
 * Verify a signed stream URL token.
 */
function verifySignedStreamUrl(string $encodedUrl, int $exp, string $sig): ?string
{
    if ($exp < time())
        return null;
    $url = base64_decode($encodedUrl, true);
    if ($url === false || !preg_match('#^https?://#i', $url))
        return null;
    $parts = parse_url($url);
    $host = $parts['host'] ?? '';
    if (!isAllowedAudioHost($host))
        return null;
    $expected = hash_hmac('sha256', $url . '|' . $exp, getStreamSecret());
    if (!hash_equals($expected, $sig))
        return null;
    return $url;
}

/**
 * Get PDO connection (MySQL primary, SQLite fallback).
 */
function getDB(): array
{
    static $cached = null;
    if ($cached !== null)
        return $cached;

    $dbName = 'viralnada_db';
    // Fast probe on loopback so unreachable MySQL fails in <200ms instead of blocking.
    $mysqlUp = false;
    $fp = @fsockopen('127.0.0.1', 3306, $errno, $errstr, 0.25);
    if (is_resource($fp)) {
        fclose($fp);
        $mysqlUp = true;
    }

    if ($mysqlUp) {
        try {
            $pdo = new PDO(
                'mysql:host=127.0.0.1;port=3306;charset=utf8mb4',
                'root',
                '',
                [
                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                    PDO::ATTR_TIMEOUT => 2,
                ]
            );
            $pdo->exec("CREATE DATABASE IF NOT EXISTS `{$dbName}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
            $pdo->exec("USE `{$dbName}`");
            initSchema($pdo, 'mysql');
            $cached = ['pdo' => $pdo, 'driver' => 'mysql'];
            return $cached;
        } catch (Throwable $e) {
            // Fall through to SQLite
        }
    }

    $sqlitePath = DATA_DIR . DIRECTORY_SEPARATOR . 'viralnada.sqlite';
    $pdo = new PDO('sqlite:' . $sqlitePath, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON');
    $pdo->exec('PRAGMA busy_timeout = 3000');
    initSchema($pdo, 'sqlite');
    $cached = ['pdo' => $pdo, 'driver' => 'sqlite'];
    return $cached;
}

/**
 * Initialize database schema & seed starter playlists if empty.
 */
function initSchema(PDO $pdo, string $driver): void
{
    try {
        $pdo->query("SELECT 1 FROM daily_stats LIMIT 1");
        $pdo->query("SELECT 1 FROM uploaded_tracks LIMIT 1");
        return;
    } catch (Throwable $e) {
        // Proceed to create missing tables
    }
    $autoInc = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    $tsDefault = $driver === 'mysql' ? 'DATETIME DEFAULT CURRENT_TIMESTAMP' : 'TEXT DEFAULT CURRENT_TIMESTAMP';

    $pdo->exec("CREATE TABLE IF NOT EXISTS favorites (
        id {$autoInc},
        track_key VARCHAR(191) NOT NULL UNIQUE,
        source VARCHAR(32) NOT NULL,
        external_id VARCHAR(128) NOT NULL,
        title VARCHAR(255) NOT NULL,
        artist VARCHAR(255) NOT NULL,
        album VARCHAR(255) DEFAULT '',
        cover TEXT,
        audio_url TEXT,
        duration INT DEFAULT 30,
        stream_type VARCHAR(32) DEFAULT 'preview',
        genre VARCHAR(120) DEFAULT '',
        created_at {$tsDefault}
    )");

    $pdo->exec("CREATE TABLE IF NOT EXISTS playlists (
        id {$autoInc},
        name VARCHAR(160) NOT NULL,
        description VARCHAR(255) DEFAULT '',
        emoji VARCHAR(16) DEFAULT '🎵',
        accent VARCHAR(32) DEFAULT '#ff3d71',
        created_at {$tsDefault}
    )");

    $pdo->exec("CREATE TABLE IF NOT EXISTS playlist_tracks (
        id {$autoInc},
        playlist_id INT NOT NULL,
        track_key VARCHAR(191) NOT NULL,
        source VARCHAR(32) NOT NULL,
        external_id VARCHAR(128) NOT NULL,
        title VARCHAR(255) NOT NULL,
        artist VARCHAR(255) NOT NULL,
        album VARCHAR(255) DEFAULT '',
        cover TEXT,
        audio_url TEXT,
        duration INT DEFAULT 30,
        stream_type VARCHAR(32) DEFAULT 'preview',
        genre VARCHAR(120) DEFAULT '',
        added_at {$tsDefault},
        UNIQUE (playlist_id, track_key)
    )");

    $pdo->exec("CREATE TABLE IF NOT EXISTS play_history (
        id {$autoInc},
        track_key VARCHAR(191) NOT NULL,
        source VARCHAR(32) NOT NULL,
        external_id VARCHAR(128) NOT NULL,
        title VARCHAR(255) NOT NULL,
        artist VARCHAR(255) NOT NULL,
        album VARCHAR(255) DEFAULT '',
        cover TEXT,
        audio_url TEXT,
        duration INT DEFAULT 30,
        stream_type VARCHAR(32) DEFAULT 'preview',
        genre VARCHAR(120) DEFAULT '',
        played_at {$tsDefault}
    )");

    $pdo->exec("CREATE TABLE IF NOT EXISTS uploaded_tracks (
        id {$autoInc},
        track_key VARCHAR(191) NOT NULL UNIQUE,
        title VARCHAR(255) NOT NULL,
        artist VARCHAR(255) NOT NULL,
        album VARCHAR(255) DEFAULT 'Koleksi Lokal',
        genre VARCHAR(120) DEFAULT 'Lokal MP3',
        file_path VARCHAR(255) NOT NULL,
        cover_path VARCHAR(255) DEFAULT '',
        duration INT DEFAULT 0,
        file_size INT DEFAULT 0,
        created_at {$tsDefault}
    )");

    $pdo->exec("CREATE TABLE IF NOT EXISTS daily_stats (
        stat_date VARCHAR(16) PRIMARY KEY,
        plays_count INT DEFAULT 0,
        seconds_listened INT DEFAULT 0
    )");

    $cnt = (int) $pdo->query("SELECT COUNT(*) FROM playlists")->fetchColumn();
    if ($cnt === 0) {
        $stmt = $pdo->prepare("INSERT INTO playlists (name, description, emoji, accent) VALUES (?, ?, ?, ?)");
        $stmt->execute(['Mood Pagi Viral', 'Lagu hits ceria untuk memulai hari penuh semangat', '☀️', '#ff7a45']);
        $stmt->execute(['Galau Malam Indo', 'Deretan lagu pop Indonesia paling menyentuh & viral', '🌙', '#7c4dff']);
        $stmt->execute(['Fokus & Santai', 'Beat chill, lo-fi, dan instrumen santai buat kerja/belajar', '🎧', '#00d2ff']);
    }
}

/**
 * File-based JSON cache helpers.
 */
function cacheGet(string $key, int $ttlSeconds = 900)
{
    $file = CACHE_DIR . DIRECTORY_SEPARATOR . preg_replace('/[^a-zA-Z0-9_-]/', '_', $key) . '.json';
    if (!is_file($file))
        return null;
    if ((time() - filemtime($file)) > $ttlSeconds)
        return null;
    $raw = @file_get_contents($file);
    if ($raw === false)
        return null;
    $data = json_decode($raw, true);
    return is_array($data) ? $data : null;
}

function cacheSet(string $key, array $data): void
{
    $file = CACHE_DIR . DIRECTORY_SEPARATOR . preg_replace('/[^a-zA-Z0-9_-]/', '_', $key) . '.json';
    @file_put_contents($file, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
}

function jsonResponse(array $payload, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
