#!/usr/bin/env ruby
# frozen_string_literal: true

require 'yaml'
require 'json'
require 'net/http'
require 'uri'
require 'time'
require_relative 'parallel'

ROOT = File.expand_path('..', __dir__)
OUT_PATH = File.join(ROOT, '_data', 'music_stats.yml')
EP_PLAYLIST_ID = 'OLAK5uy_lLh5QLenn64E4AYxq0nReedtJHcuNEb2Y'
SINGLE_VIDEO_ID = '98tWE9E7BH8'
FALLBACK_EP_VIDEOS = %w[gF1kaRTX3ZM tyqHKsXYsiY tNy_1RYMdew 2XTOWJNug5M].freeze

SPOTIFY_EP_URL = 'https://open.spotify.com/album/45alOs7RNrRLIcg5GJ6Ab7'
SPOTIFY_SINGLE_URL = 'https://open.spotify.com/album/2ATQBiPoVuSogAdMz0utgj'
APPLE_EP_ID = '1895156810'
APPLE_SINGLE_ID = '1887411732'
TIDAL_EP_URL = 'https://tidal.com/album/518176351/u'
TIDAL_SINGLE_URL = 'https://tidal.com/track/509537626/u'

SNIPPETS = [
  { 'label' => 'ending snippet', 'path' => 'music/snippets/unrequited-love/you_ending_snippet.mp3', 'duration_sec' => 30.9, 'bitrate_kbps' => 192, 'size_kb' => 724.3 },
  { 'label' => 'snippet #2', 'path' => 'music/snippets/unrequited-love/you_snippet_2.mp3', 'duration_sec' => 7.3, 'bitrate_kbps' => 320, 'size_kb' => 287.9 }
].freeze

def load_existing
  return {} unless File.exist?(OUT_PATH)

  data = YAML.safe_load(File.read(OUT_PATH), permitted_classes: [Time, Date], aliases: true)
  data.is_a?(Hash) ? data : {}
rescue StandardError
  {}
end

def http_request(url, method: :get, limit: 4)
  return nil if limit <= 0

  uri = URI.parse(url)
  http = Net::HTTP.new(uri.host, uri.port)
  http.use_ssl = uri.scheme == 'https'
  http.open_timeout = 8
  http.read_timeout = 12
  klass = method == :head ? Net::HTTP::Head : Net::HTTP::Get
  req = klass.new(uri.request_uri)
  req['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
  req['Accept-Language'] = 'en-US,en;q=0.9'
  res = http.request(req)
  if res.is_a?(Net::HTTPRedirection) && res['location']
    return http_request(res['location'], method: method, limit: limit - 1)
  end

  res
rescue StandardError
  nil
end

def http_get(url)
  res = http_request(url, method: :get)
  return nil unless res.is_a?(Net::HTTPSuccess)

  res.body.to_s.force_encoding('UTF-8')
end

def format_duration(seconds)
  sec = seconds.to_i
  return '0:00' if sec <= 0

  format('%d:%02d', sec / 60, sec % 60)
end

def fetch_playlist_video_ids(playlist_id)
  html = http_get("https://www.youtube.com/playlist?list=#{playlist_id}")
  return FALLBACK_EP_VIDEOS unless html

  ids = html.scan(/"videoId":"([A-Za-z0-9_-]{11})"/).flatten.uniq
  ids.size >= 4 ? ids.first(4) : FALLBACK_EP_VIDEOS
end

def fetch_youtube_video(video_id, fallback_entry = {})
  html = http_get("https://www.youtube.com/watch?v=#{video_id}")
  if html
    m = html.match(/var ytInitialPlayerResponse\s*=\s*(\{.*?\});/m)
    if m
      begin
        data = JSON.parse(m[1])
        vd = data['videoDetails'] || {}
        mf = (data['microformat'] || {})['playerMicroformatRenderer'] || {}
        views = vd['viewCount'].to_i
        length_sec = vd['lengthSeconds'].to_i
        published = mf['publishDate'].to_s
        return {
          'video_id' => video_id,
          'url' => "https://music.youtube.com/watch?v=#{video_id}",
          'yt_title' => vd['title'].to_s,
          'views' => views > 0 ? views : fallback_entry['views'].to_i,
          'duration_sec' => length_sec > 0 ? length_sec : fallback_entry['duration_sec'].to_i,
          'duration_label' => format_duration(length_sec > 0 ? length_sec : fallback_entry['duration_sec'].to_i),
          'published' => published.empty? ? fallback_entry['published'].to_s : published
        }
      rescue JSON::ParserError
        # fall through to fallback
      end
    end
  end

  dur = fallback_entry['duration_sec'].to_i
  {
    'video_id' => video_id,
    'url' => "https://music.youtube.com/watch?v=#{video_id}",
    'yt_title' => fallback_entry['yt_title'].to_s,
    'views' => fallback_entry['views'].to_i,
    'duration_sec' => dur,
    'duration_label' => format_duration(dur),
    'published' => fallback_entry['published'].to_s
  }
end

def fetch_spotify_status(fallback_plat = {})
  ep_ok, single_ok = ScriptParallel.map([SPOTIFY_EP_URL, SPOTIFY_SINGLE_URL], max_threads: 2) do |u|
    !http_get("https://open.spotify.com/oembed?url=#{URI.encode_www_form_component(u)}").nil?
  end
  verified = (ep_ok ? 1 : 0) + (single_ok ? 1 : 0)
  if verified == 0 && fallback_plat['live']
    return fallback_plat
  end

  live = verified > 0
  {
    'id' => 'spotify',
    'name' => 'Spotify',
    'url' => SPOTIFY_EP_URL,
    'live' => live,
    'status' => live ? 'live' : 'offline',
    'metric' => live ? "#{verified} releases (5 cuts)" : 'unavailable',
    'note' => 'plays private',
    'color' => '#1db954'
  }
end

def fetch_apple_status(fallback_plat = {})
  ep_body, single_body = ScriptParallel.map([
    "https://itunes.apple.com/lookup?id=#{APPLE_EP_ID}&entity=song",
    "https://itunes.apple.com/lookup?id=#{APPLE_SINGLE_ID}"
  ], max_threads: 2) { |u| http_get(u) }
  ep_json = ep_body ? JSON.parse(ep_body) : {}
  single_json = single_body ? JSON.parse(single_body) : {}

  ep_results = Array(ep_json['results'])
  single_results = Array(single_json['results'])
  ep_album = ep_results.find { |r| r['wrapperType'] == 'collection' } || {}
  ep_tracks_count = ep_results.count { |r| r['wrapperType'] == 'track' }
  single_tracks_count = single_results.count { |r| r['wrapperType'] == 'track' }

  if ep_tracks_count == 0 && single_tracks_count == 0 && fallback_plat['live']
    return fallback_plat
  end

  genre = ep_album['primaryGenreName'].to_s
  releases_verified = (!ep_album.empty? ? 1 : 0) + (single_tracks_count > 0 ? 1 : 0)
  live = releases_verified > 0
  detail_parts = []
  detail_parts << genre unless genre.empty?
  detail_parts << "#{releases_verified} releases" if releases_verified > 0

  {
    'id' => 'apple',
    'name' => 'Apple Music',
    'url' => "https://music.apple.com/in/album/unrequited-love-ep/#{APPLE_EP_ID}",
    'live' => live,
    'status' => live ? 'live' : 'unavailable',
    'metric' => detail_parts.empty? ? 'catalog unavailable' : detail_parts.join(' · '),
    'note' => 'plays private',
    'genre' => genre,
    'color' => '#fa243c'
  }
rescue StandardError
  fallback_plat.empty? ? {
    'id' => 'apple', 'name' => 'Apple Music',
    'url' => "https://music.apple.com/in/album/unrequited-love-ep/#{APPLE_EP_ID}",
    'live' => false, 'status' => 'unavailable', 'metric' => 'check failed', 'note' => 'plays private', 'color' => '#fa243c'
  } : fallback_plat
end

def fetch_tidal_status(fallback_plat = {})
  ep_ok, single_ok = ScriptParallel.map([TIDAL_EP_URL, TIDAL_SINGLE_URL], max_threads: 2) do |u|
    http_request(u, method: :get).is_a?(Net::HTTPSuccess)
  end
  verified = (ep_ok ? 1 : 0) + (single_ok ? 1 : 0)
  return fallback_plat if verified == 0 && fallback_plat['live']

  live = verified > 0
  {
    'id' => 'tidal',
    'name' => 'Tidal',
    'url' => TIDAL_EP_URL,
    'live' => live,
    'status' => live ? 'live' : 'unavailable',
    'metric' => live ? "#{verified} #{verified == 1 ? 'release' : 'releases'}" : 'unavailable',
    'note' => 'plays private',
    'color' => '#00d2ff'
  }
end

def git_commits_for(rel_path)
  out = IO.popen(['git', '-C', ROOT, 'log', '--oneline', '--', rel_path], &:read)
  $?.success? ? out.lines.size : 0
rescue StandardError
  0
end

def parse_song_file(abs_path)
  raw = File.read(abs_path, encoding: 'UTF-8')
  m = raw.match(/\A---\r?\n(.*?)\r?\n---\r?\n(.*)\z/m)
  return nil unless m

  fm = YAML.safe_load(m[1], permitted_classes: [Time, Date], aliases: true) || {}
  body = m[2].to_s

  sections = body.scan(/^##+\s+/).size
  lines = body.lines.map(&:strip).reject do |line|
    line.empty? || line.start_with?('#', '---', '{%', '<')
  end
  plain_lines = lines.map do |line|
    line.gsub(/\[([^\]]+)\]\([^)]+\)/, '\1').gsub(/[*_`]/, '').strip
  end.reject(&:empty?)

  words_arr = plain_lines.join(' ').scan(/[A-Za-z0-9']+/)
  unique_words = words_arr.map(&:downcase).uniq

  slug = File.basename(abs_path, '.md')
  rel_path = abs_path.sub("#{ROOT}/", '').sub("#{ROOT}\\", '').tr('\\', '/')

  {
    'slug' => slug,
    'title' => fm['title'].to_s,
    'order' => fm['order'].to_i,
    'featuring' => fm['featuring'].to_s,
    'instrumental' => fm['instrumental'] == true,
    'single_released' => fm['single_released'] == true,
    'url' => "/unrequited-love/#{slug}.html",
    'sections' => sections,
    'lyric_lines' => plain_lines.size,
    'words' => words_arr.size,
    'unique_words' => unique_words.size,
    'commits' => git_commits_for(rel_path)
  }
end

existing = load_existing
existing_by_vid = {}
Array(existing['tracks']).each do |t|
  existing_by_vid[t['video_id']] = t if t.is_a?(Hash) && t['video_id']
end
if existing['single'].is_a?(Hash) && existing['single']['video_id']
  existing_by_vid[existing['single']['video_id']] = existing['single']
end
existing_plats = {}
Array(existing['platforms']).each do |p|
  existing_plats[p['id']] = p if p.is_a?(Hash) && p['id']
end

playlist_fut = Thread.new { fetch_playlist_video_ids(EP_PLAYLIST_ID) }
single_fut = Thread.new { fetch_youtube_video(SINGLE_VIDEO_ID, existing_by_vid[SINGLE_VIDEO_ID] || {}) }
spotify_fut = Thread.new { fetch_spotify_status(existing_plats['spotify'] || {}) }
apple_fut = Thread.new { fetch_apple_status(existing_plats['apple'] || {}) }
tidal_fut = Thread.new { fetch_tidal_status(existing_plats['tidal'] || {}) }

song_files = Dir.glob(File.join(ROOT, 'pages', '_unrequited-love', '*.md')).sort
songs = ScriptParallel.map(song_files, max_threads: 4) { |f| parse_song_file(f) }.compact.sort_by { |s| s['order'] }

ep_video_ids = playlist_fut.value
ep_yt = ScriptParallel.map(ep_video_ids, max_threads: 4) do |vid|
  fetch_youtube_video(vid, existing_by_vid[vid] || {})
end
single_yt = single_fut.value

combined_tracks = []
you_song = songs.find { |s| s['slug'] == 'you' } || {}
combined_tracks << {
  'key' => 'you-single',
  'release' => 'single',
  'order' => 0,
  'title' => 'you (single)',
  'url' => '/pages/ventures/you.html',
  'featuring' => '',
  'instrumental' => false,
  'views' => single_yt['views'],
  'duration_sec' => single_yt['duration_sec'],
  'duration_label' => single_yt['duration_label'],
  'published' => single_yt['published'],
  'video_id' => single_yt['video_id'],
  'yt_url' => single_yt['url'],
  'words' => you_song['words'].to_i,
  'unique_words' => you_song['unique_words'].to_i,
  'lyric_lines' => you_song['lyric_lines'].to_i,
  'sections' => you_song['sections'].to_i,
  'commits' => you_song['commits'].to_i
}

songs.each_with_index do |song, idx|
  yt = ep_yt[idx] || {}
  combined_tracks << {
    'key' => song['slug'],
    'release' => 'ep',
    'order' => song['order'],
    'title' => song['title'],
    'url' => song['url'],
    'featuring' => song['featuring'],
    'instrumental' => song['instrumental'],
    'views' => yt['views'].to_i,
    'duration_sec' => yt['duration_sec'].to_i,
    'duration_label' => yt['duration_label'].to_s,
    'published' => yt['published'].to_s,
    'video_id' => yt['video_id'].to_s,
    'yt_url' => yt['url'].to_s,
    'words' => song['words'],
    'unique_words' => song['unique_words'],
    'lyric_lines' => song['lyric_lines'],
    'sections' => song['sections'],
    'commits' => song['commits']
  }
end

ep_tracks = combined_tracks.select { |t| t['release'] == 'ep' }
ep_runtime_sec = ep_tracks.sum { |t| t['duration_sec'].to_i }
ep_views = ep_tracks.sum { |t| t['views'].to_i }
single_views = single_yt['views'].to_i
total_views = single_views + ep_views
you_ep_views = (ep_tracks.find { |t| t['key'] == 'you' } || {})['views'].to_i
you_combined_views = single_views + you_ep_views

total_words = songs.sum { |s| s['words'].to_i }
total_unique_words = songs.sum { |s| s['unique_words'].to_i }
total_lines = songs.sum { |s| s['lyric_lines'].to_i }
total_sections = songs.sum { |s| s['sections'].to_i }

spotify_plat = spotify_fut.value
apple_plat = apple_fut.value
tidal_plat = tidal_fut.value
yt_plat = {
  'id' => 'youtube',
  'name' => 'YouTube Music',
  'url' => "https://www.youtube.com/playlist?list=#{EP_PLAYLIST_ID}",
  'live' => true,
  'status' => 'live',
  'metric' => "#{total_views} plays",
  'note' => '5 cuts live',
  'color' => '#ff4757'
}
bandcamp_plat = {
  'id' => 'bandcamp',
  'name' => 'Bandcamp',
  'url' => '',
  'live' => false,
  'status' => 'pending',
  'metric' => 'setting up',
  'note' => 'not live yet',
  'color' => '#629aa9'
}

platforms = [yt_plat, spotify_plat, apple_plat, tidal_plat, bandcamp_plat]
platforms_live = platforms.count { |p| p['live'] }

existing_sn_by_label = {}
Array(existing['snippets']).each do |sn|
  existing_sn_by_label[sn['label']] = sn['size_kb'] if sn.is_a?(Hash) && sn['label'] && sn['size_kb'].to_f > 0
end

snippets_out = SNIPPETS.map do |sn|
  abs_sn = File.join(ROOT, sn['path'].sub(%r{^/}, ''))
  size_kb = if File.exist?(abs_sn)
              (File.size(abs_sn) / 1024.0).round(1)
            else
              existing_sn_by_label[sn['label']] || sn['size_kb'] || 0.0
            end
  sn.merge('size_kb' => size_kb)
end

tracks_with_pct = combined_tracks.map do |t|
  pct = total_views > 0 ? ((t['views'].to_f / total_views) * 100.0).round(1) : 0.0
  t.merge('share_pct' => pct)
end

payload = {
  'generated_at' => Time.now.utc.iso8601,
  'synced_date' => Time.now.utc.strftime('%Y-%m-%d'),
  'releases_count' => 2,
  'unique_songs_count' => songs.size,
  'cuts_count' => tracks_with_pct.size,
  'platforms_live' => platforms_live,
  'platforms_total' => platforms.size,
  'genre' => apple_plat['genre'].to_s,
  'total_views' => total_views,
  'single_views' => single_views,
  'ep_views' => ep_views,
  'you_combined_views' => you_combined_views,
  'ep_runtime_sec' => ep_runtime_sec,
  'ep_runtime' => format_duration(ep_runtime_sec),
  'total_runtime_sec' => ep_runtime_sec + single_yt['duration_sec'].to_i,
  'total_runtime' => format_duration(ep_runtime_sec + single_yt['duration_sec'].to_i),
  'total_words' => total_words,
  'total_unique_words' => total_unique_words,
  'total_lines' => total_lines,
  'total_sections' => total_sections,
  'platforms' => platforms,
  'single' => combined_tracks.first,
  'tracks' => tracks_with_pct,
  'snippets' => snippets_out
}

File.write(OUT_PATH, YAML.dump(payload), encoding: 'UTF-8')
puts "Wrote #{OUT_PATH} (#{total_views} yt views, #{platforms_live}/#{platforms.size} platforms live)"
