#!/usr/bin/env ruby
# frozen_string_literal: true

require "date"
require "json"
require "net/http"
require "uri"
require "yaml"
require_relative "repo_git_stats"

ROOT = File.expand_path("..", __dir__)
OUTPUT_PATH = File.join(ROOT, "_data", "github_contributions.yml")
VENTURE_STATS_PATH = File.join(ROOT, "_data", "venture_stats.yml")
USERNAME = ENV["GITHUB_USER"] || "bsod2528"

def http_get(url, headers = {})
  uri = URI(url)
  req = Net::HTTP::Get.new(uri)
  req["User-Agent"] = "bsod2528-jekyll-contributions"
  headers.each { |k, v| req[k] = v }
  res = Net::HTTP.start(uri.host, uri.port, use_ssl: true, open_timeout: 10, read_timeout: 15) do |http|
    http.request(req)
  end
  res.is_a?(Net::HTTPSuccess) ? res.body : nil
rescue StandardError => e
  warn "Warning: request failed for #{url}: #{e.message}"
  nil
end

def fetch_public_event_commits(user, commits_by_date)
  raw = http_get(
    "https://api.github.com/users/#{user}/events/public?per_page=100",
    "Accept" => "application/vnd.github+json"
  )
  return unless raw

  events = JSON.parse(raw)
  return unless events.is_a?(Array)

  events.each do |ev|
    next unless ev["type"] == "PushEvent"

    repo_name = ev.dig("repo", "name")
    date_str = (ev["created_at"] || "")[0, 10]
    next unless repo_name && date_str =~ /\A\d{4}-\d{2}-\d{2}\z/

    commits = ev.dig("payload", "commits") || []
    commits.each do |c|
      sha = c["sha"]
      next unless sha && !sha.empty?
      next if commits_by_date[date_str].any? { |x| x["sha"] == sha }

      msg = (c["message"] || "").lines.first.to_s.strip
      commits_by_date[date_str] << {
        "repo" => repo_name,
        "sha" => sha,
        "short" => sha[0, 7],
        "message" => msg,
      }
    end
  end
rescue StandardError
  nil
end

def merge_venture_commits(commits_by_date)
  return unless File.exist?(VENTURE_STATS_PATH)

  vstats = YAML.safe_load(File.read(VENTURE_STATS_PATH)) || {}
  vstats.each_value do |repo_data|
    map = repo_data.dig("activity", "commits_by_date")
    next unless map.is_a?(Hash)

    map.each do |date_str, list|
      next unless list.is_a?(Array)
      list.each do |entry|
        sha = entry["sha"]
        next if commits_by_date[date_str].any? { |x| x["sha"] == sha }

        commits_by_date[date_str] << entry
      end
    end
  end
rescue StandardError
  nil
end

def parse_contributions(html, commits_by_date, contributors)
  tooltip_counts = {}
  html.scan(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>(.*?)<\/tool-tip>/m) do |target_id, raw_text|
    text = raw_text.gsub(/<[^>]+>/, "").strip
    count = if text =~ /\ANo contributions/i
      0
    elsif text =~ /(\d[\d,]*)\s+contributions?/i
      Regexp.last_match(1).delete(",").to_i
    else
      0
    end
    tooltip_counts[target_id] = count
  end

  days = []
  html.scan(/<td\b([^>]*\bdata-date="[^"]+"[^>]*)>/m) do |attr_match|
    attrs = attr_match[0]
    date_m = attrs.match(/\bdata-date="(\d{4}-\d{2}-\d{2})"/)
    level_m = attrs.match(/\bdata-level="(\d)"/)
    id_m = attrs.match(/\bid="([^"]+)"/)
    next unless date_m

    date_str = date_m[1]
    level = level_m ? level_m[1].to_i : 0
    cell_id = id_m ? id_m[1] : nil
    count = cell_id && tooltip_counts.key?(cell_id) ? tooltip_counts[cell_id] : (level.positive? ? level : 0)
    days << { "date" => date_str, "count" => count, "level" => level }
  end

  return nil if days.empty?

  days.sort_by! { |d| d["date"] }
  headline_total = if html =~ /([\d,]+)\s+contributions\s+in\s+the\s+last\s+year/i
    Regexp.last_match(1).delete(",").to_i
  else
    days.sum { |d| d["count"] }
  end

  by_date = days.each_with_object({}) { |d, h| h[d["date"]] = d }
  first_date = Date.parse(days.first["date"])
  last_date = Date.parse(days.last["date"])
  grid_start = first_date - first_date.wday

  weeks = []
  cursor = grid_start
  week_idx = 0
  while cursor <= last_date
    cells = []
    week_total = 0
    7.times do
      iso = cursor.strftime("%Y-%m-%d")
      entry = by_date[iso]
      in_range = cursor >= first_date && cursor <= last_date
      count = entry ? entry["count"] : 0
      level = entry ? entry["level"] : 0
      week_total += count if in_range
      cells << {
        "date" => iso,
        "count" => count,
        "level" => level,
        "pad" => !in_range,
      }
      cursor += 1
    end

    sun = Date.parse(cells.first["date"])
    week_month = sun.day <= 7 ? sun.strftime("%b") : ""

    weeks << {
      "index" => week_idx,
      "total" => week_total,
      "month" => week_month,
      "start" => cells.first["date"],
      "days" => cells,
    }
    week_idx += 1
  end

  window_commits = {}
  commits_by_date.each do |iso, list|
    d = Date.parse(iso)
    window_commits[iso] = list if d >= first_date && d <= last_date
  end

  active_days = days.count { |d| d["count"].positive? }
  max_day = days.max_by { |d| d["count"] }
  max_week = weeks.max_by { |w| w["total"] }

  longest_streak = 0
  running = 0
  days.each do |d|
    if d["count"].positive?
      running += 1
      longest_streak = running if running > longest_streak
    else
      running = 0
    end
  end

  {
    "user" => USERNAME,
    "total" => headline_total,
    "active_days" => active_days,
    "longest_streak" => longest_streak,
    "max_day_count" => max_day ? max_day["count"] : 0,
    "max_day_date" => max_day ? max_day["date"] : "",
    "max_week_total" => max_week ? max_week["total"] : 0,
    "start_date" => first_date.strftime("%d %b %Y"),
    "end_date" => last_date.strftime("%d %b %Y"),
    "weeks" => weeks,
    "commits_by_date" => window_commits,
    "contributors" => contributors,
  }
end

site_git_fut = Thread.new { RepoGitStats.extract(ROOT, repo_name: "#{USERNAME}/#{USERNAME}.github.io") }
events_fut = Thread.new do
  event_commits = Hash.new { |h, k| h[k] = [] }
  fetch_public_event_commits(USERNAME, event_commits)
  event_commits
end
html_fut = Thread.new { http_get("https://github.com/users/#{USERNAME}/contributions") }

site_git = site_git_fut.value
commits_by_date = Hash.new { |h, k| h[k] = [] }
site_git["commits_by_date"].each { |k, v| commits_by_date[k] = v.dup }
merge_venture_commits(commits_by_date)
events_fut.value.each do |date_str, list|
  list.each do |entry|
    next if commits_by_date[date_str].any? { |x| x["sha"] == entry["sha"] }

    commits_by_date[date_str] << entry
  end
end

existing = File.exist?(OUTPUT_PATH) ? YAML.safe_load(File.read(OUTPUT_PATH)) : nil
html = html_fut.value
payload = html ? parse_contributions(html, commits_by_date, site_git["contributors"]) : nil

if payload
  header = "# Auto-generated by scripts/fetch_github_contributions.rb\n"
  File.write(OUTPUT_PATH, header + YAML.dump(payload))
  puts "#{USERNAME}: #{payload['total']} contributions, #{payload['commits_by_date'].values.flatten.size} indexed commits, #{payload['contributors'].size} contributor(s)"
elsif existing
  warn "Using cached contributions data in #{OUTPUT_PATH}"
else
  warn "Error: no contributions data available"
  exit 1
end
