# frozen_string_literal: true

require "date"
require "open3"

module RepoGitStats
  module_function

  NOREPLY_RE = /\A(\d+)\+([^@]+)@users\.noreply\.github\.com\z/i.freeze

  def run_git(repo_dir, *args)
    out, _err, status = Open3.capture3("git", "-C", repo_dir, *args)
    status.success? ? out : ""
  end

  def commit_level(count, max_count)
    return 0 if count <= 0
    return 4 if max_count <= 1

    ratio = count.to_f / max_count.to_f
    return 1 if ratio <= 0.25
    return 2 if ratio <= 0.50
    return 3 if ratio <= 0.75

    4
  end

  def build_activity(counts_by_date, commits_by_date, first_date, last_date)
    return nil unless first_date && last_date

    grid_start = first_date - first_date.wday
    window_counts = counts_by_date.select do |iso, _|
      d = Date.parse(iso)
      d >= first_date && d <= last_date
    end
    max_day_pair = window_counts.max_by { |_, c| c }
    max_day_count = max_day_pair ? max_day_pair[1] : 0

    weeks = []
    cursor = grid_start
    week_idx = 0
    total_in_window = 0
    active_days = 0
    longest_streak = 0
    running = 0

    while cursor <= last_date
      cells = []
      week_total = 0
      7.times do
        iso = cursor.strftime("%Y-%m-%d")
        in_range = cursor >= first_date && cursor <= last_date
        count = in_range ? (counts_by_date[iso] || 0) : 0
        level = in_range ? commit_level(count, max_day_count) : 0
        if in_range
          week_total += count
          total_in_window += count
          if count.positive?
            active_days += 1
            running += 1
            longest_streak = running if running > longest_streak
          else
            running = 0
          end
        end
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

    max_week = weeks.max_by { |w| w["total"] }
    {
      "total" => total_in_window,
      "active_days" => active_days,
      "longest_streak" => longest_streak,
      "max_day_count" => max_day_count,
      "max_day_date" => max_day_pair ? max_day_pair[0] : "",
      "max_week_total" => max_week ? max_week["total"] : 0,
      "start_date" => first_date.strftime("%d %b %Y"),
      "end_date" => last_date.strftime("%d %b %Y"),
      "weeks" => weeks,
      "commits_by_date" => window_commits,
    }
  end

  def extract(repo_dir, repo_name:)
    raw = run_git(repo_dir, "log", "--no-merges", "--numstat", "--format=__COMMIT__%an|%ae|%cs|%H|%s")
    raw = run_git(repo_dir, "log", "--numstat", "--format=__COMMIT__%an|%ae|%cs|%H|%s") if raw.empty?

    records = []
    cur = nil
    raw.each_line do |line|
      if line.start_with?("__COMMIT__")
        records << cur if cur
        parts = line.delete_prefix("__COMMIT__").chomp.split("|", 5)
        name = (parts[0] || "").strip
        email = (parts[1] || "").strip.downcase
        date = (parts[2] || "").strip
        sha = (parts[3] || "").strip
        msg = (parts[4] || "").strip
        gh_id = nil
        gh_handle = nil
        if (m = email.match(NOREPLY_RE))
          gh_id = m[1]
          gh_handle = m[2]
        end
        cur = {
          name: name,
          email: email,
          gh_id: gh_id,
          gh_handle: gh_handle,
          date: date,
          sha: sha,
          msg: msg,
          adds: 0,
          dels: 0,
        }
      elsif cur && !line.strip.empty?
        cols = line.split("\t")
        if cols.length >= 2
          cur[:adds] += cols[0].to_i if cols[0] =~ /\A\d+\z/
          cur[:dels] += cols[1].to_i if cols[1] =~ /\A\d+\z/
        end
      end
    end
    records << cur if cur

    return { "activity" => nil, "contributors" => [], "commits_by_date" => {} } if records.empty?

    # Merge commits belonging to the same person across changing git names/emails (union-find)
    parent = Array.new(records.size) { |i| i }
    find = lambda do |i|
      while parent[i] != i
        parent[i] = parent[parent[i]]
        i = parent[i]
      end
      i
    end
    unite = lambda do |a, b|
      ra = find.call(a)
      rb = find.call(b)
      parent[rb] = ra unless ra == rb
    end

    by_email = {}
    by_gh_id = {}
    by_name = {}
    records.each_with_index do |r, idx|
      unless r[:email].empty?
        by_email[r[:email]] ? unite.call(by_email[r[:email]], idx) : (by_email[r[:email]] = idx)
      end
      if r[:gh_id]
        by_gh_id[r[:gh_id]] ? unite.call(by_gh_id[r[:gh_id]], idx) : (by_gh_id[r[:gh_id]] = idx)
      end
      lower_name = r[:name].downcase
      unless lower_name.empty? || lower_name == "unknown" || lower_name == "root"
        by_name[lower_name] ? unite.call(by_name[lower_name], idx) : (by_name[lower_name] = idx)
      end
    end

    all_dates = records.map { |r| r[:date] }.reject(&:empty?).sort
    span_start = all_dates.empty? ? Date.today : Date.parse(all_dates.first)
    span_end = all_dates.empty? ? Date.today : Date.parse(all_dates.last)
    span_days = [(span_end - span_start).to_i, 1].max
    bucket_count = 24

    groups = Hash.new do |h, k|
      h[k] = {
        commits: 0,
        adds: 0,
        dels: 0,
        names: Hash.new(0),
        handles: Hash.new(0),
        dates: [],
        buckets: Array.new(bucket_count, 0),
      }
    end

    counts_by_date = Hash.new(0)
    commits_by_date = Hash.new { |h, k| h[k] = [] }

    records.each_with_index do |r, idx|
      root_id = find.call(idx)
      g = groups[root_id]
      g[:commits] += 1
      g[:adds] += r[:adds]
      g[:dels] += r[:dels]
      g[:names][r[:name]] += 1 unless r[:name].empty?
      if r[:gh_handle]
        g[:handles][r[:gh_handle]] += 1
      elsif r[:name] =~ /\A[a-zA-Z0-9-]{2,39}\z/
        g[:handles][r[:name]] += 1
      end

      next if r[:date].empty?

      g[:dates] << r[:date]
      d = Date.parse(r[:date])
      b = (((d - span_start).to_f / span_days) * (bucket_count - 1)).round.clamp(0, bucket_count - 1)
      g[:buckets][b] += 1

      counts_by_date[r[:date]] += 1
      if commits_by_date[r[:date]].size < 25
        commits_by_date[r[:date]] << {
          "repo" => repo_name,
          "sha" => r[:sha],
          "short" => r[:sha][0, 7],
          "message" => r[:msg],
        }
      end
    end

    total_commits = records.size
    global_bucket_max = groups.values.flat_map { |g| g[:buckets] }.max || 1
    global_bucket_max = 1 if global_bucket_max < 1

    label_fmt = span_days < 120 ? "%d %b %y" : "%b %y"
    bucket_labels = Array.new(bucket_count) do |bi|
      bd = span_start + ((span_days.to_f * bi) / (bucket_count - 1)).round
      bd.strftime(label_fmt)
    end

    contributors = groups.values.map do |g|
      handle = g[:handles].max_by { |k, v| [v, k.downcase == "bsod2528" ? 1 : 0] }&.first
      display = handle || g[:names].max_by { |_, v| v }&.first || "contributor"
      sorted_dates = g[:dates].sort
      timeline = g[:buckets].each_with_index.map do |cnt, bi|
        pct = cnt.zero? ? 0 : [((cnt.to_f / global_bucket_max) * 100).round, 10].max
        {
          "label" => bucket_labels[bi],
          "count" => cnt,
          "pct" => pct,
        }
      end
      {
        "name" => display,
        "github" => handle,
        "commits" => g[:commits],
        "pct" => ((g[:commits].to_f / total_commits) * 100).round(1),
        "additions" => g[:adds],
        "deletions" => g[:dels],
        "first_date" => sorted_dates.first || "",
        "last_date" => sorted_dates.last || "",
        "timeline" => timeline,
      }
    end
    contributors.sort_by! { |c| -c["commits"] }

    activity = if all_dates.empty?
      nil
    else
      act_end = Date.parse(all_dates.last)
      act_start = act_end - 364
      build_activity(counts_by_date, commits_by_date, act_start, act_end)
    end

    {
      "activity" => activity,
      "contributors" => contributors,
      "commits_by_date" => commits_by_date,
    }
  end
end
