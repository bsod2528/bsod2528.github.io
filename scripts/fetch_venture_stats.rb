#!/usr/bin/env ruby
# frozen_string_literal: true

require "date"
require "tmpdir"
require "yaml"
require_relative "repo_git_stats"
require_relative "parallel"

ROOT = File.expand_path("..", __dir__)
VENTURES_PATH = File.join(ROOT, "_data", "ventures.yml")
OUTPUT_PATH = File.join(ROOT, "_data", "venture_stats.yml")

MEDIA_EXTS = %w[.png .jpg .jpeg .gif .mp4 .mp3 .mov .wav .webp .svg .ico].freeze

EXT_META = {
  "v" => { label: ".v", color: "#b2b7f8" },
  "sv" => { label: ".sv", color: "#DAE1C2" },
  "svh" => { label: ".svh", color: "#c9d4a6" },
  "vh" => { label: ".vh", color: "#9da3e8" },
  "py" => { label: ".py", color: "#3572A5" },
  "c" => { label: ".c", color: "#6c7a89" },
  "h" => { label: ".h", color: "#8a99a8" },
  "cpp" => { label: ".cpp", color: "#f34b7d" },
  "hpp" => { label: ".hpp", color: "#d9436f" },
  "js" => { label: ".js", color: "#f1e05a" },
  "ts" => { label: ".ts", color: "#3178c6" },
  "html" => { label: ".html", color: "#e34c26" },
  "css" => { label: ".css", color: "#563d7c" },
  "scss" => { label: ".scss", color: "#c6538c" },
  "sql" => { label: ".sql", color: "#e38c00" },
  "sh" => { label: ".sh", color: "#89e051" },
  "md" => { label: ".md", color: "#083fa1" },
  "yml" => { label: ".yml", color: "#cb171e" },
  "yaml" => { label: ".yaml", color: "#cb171e" },
  "json" => { label: ".json", color: "#4f5b66" },
  "toml" => { label: ".toml", color: "#9c4221" },
  "txt" => { label: ".txt", color: "#6b6578" },
  "asm" => { label: ".asm", color: "#6E4C13" },
  "s" => { label: ".s", color: "#6E4C13" },
  "mk" => { label: ".mk", color: "#427819" },
  "tcl" => { label: ".tcl", color: "#e4cc98" },
  "xdc" => { label: ".xdc", color: "#7f8c8d" },
  "hex" => { label: ".hex", color: "#7c5cbf" },
  "mem" => { label: ".mem", color: "#7c5cbf" },
}.freeze

FALLBACK_COLORS = %w[#9a63ff #ff869a #58a6ff #3fb950 #f1e05a #e38c00 #56d4dd].freeze

def contrast_text(hex)
  clean = hex.to_s.delete("#")
  return "#ffffff" unless clean.length == 6

  r = clean[0..1].to_i(16)
  g = clean[2..3].to_i(16)
  b = clean[4..5].to_i(16)
  luminance = (0.299 * r) + (0.587 * g) + (0.114 * b)
  luminance > 155 ? "#111111" : "#ffffff"
end

def human_size(bytes)
  return "0B" if bytes <= 0
  return "#{bytes}B" if bytes < 1024

  units = %w[K M G]
  val = bytes.to_f / 1024.0
  idx = 0
  while val >= 1024.0 && idx < units.length - 1
    val /= 1024.0
    idx += 1
  end
  val < 10 ? format("%.1f%s", val, units[idx]) : format("%.0f%s", val, units[idx])
end

def text_file?(path)
  sample = File.binread(path, 8192)
  sample && !sample.include?("\x00")
rescue StandardError
  false
end

def count_lines(path)
  data = File.binread(path)
  return 0 if data.empty?

  lines = data.count("\n")
  data.end_with?("\n") ? lines : lines + 1
rescue StandardError
  0
end

def collect_repo_stats(repo, tmp_dir)
  slug = repo.tr("/", "_")
  dest = File.join(tmp_dir, slug)
  clone_env = { "GIT_TERMINAL_PROMPT" => "0" }
  ok = system(
    clone_env,
    "git",
    "clone",
    "--quiet",
    "--no-tags",
    "https://github.com/#{repo}.git",
    dest,
    out: File::NULL,
    err: File::NULL
  )
  unless ok
    warn "Warning: failed to clone #{repo}"
    return nil
  end

  total_files = 0
  folders = {}
  workspace_bytes = 0
  git_bytes = 0
  code_map = Hash.new { |h, k| h[k] = { files: 0, lines: 0 } }
  largest_file = nil
  largest_non_media = nil
  smallest_file = nil

  stack = [dest]
  until stack.empty?
    cur = stack.pop
    Dir.each_child(cur) do |entry|
      full = File.join(cur, entry)
      rel = full.delete_prefix("#{dest}/").delete_prefix("#{dest}\\").tr("\\", "/")

      if rel == ".git" || rel.start_with?(".git/")
        if File.directory?(full) && !File.symlink?(full)
          stack.push(full)
        elsif File.file?(full)
          git_bytes += File.size(full)
        end
        next
      end

      if File.directory?(full) && !File.symlink?(full)
        folders[rel] = true
        stack.push(full)
      elsif File.file?(full)
        total_files += 1
        size = File.size(full)
        workspace_bytes += size

        largest_file = { path: rel, size: size } if largest_file.nil? || size > largest_file[:size]

        ext = File.extname(entry).downcase
        unless MEDIA_EXTS.include?(ext)
          if largest_non_media.nil? || size > largest_non_media[:size]
            largest_non_media = { path: rel, size: size }
          end
        end

        if size > 0 && (smallest_file.nil? || size < smallest_file[:size])
          smallest_file = { path: rel, size: size }
        end

        next if MEDIA_EXTS.include?(ext)

        key = ext.delete_prefix(".")
        next if key.empty? || !text_file?(full)

        code_map[key][:files] += 1
        code_map[key][:lines] += count_lines(full)
      end
    end
  end

  fallback_idx = 0
  code_list = code_map.filter_map do |ext, info|
    next if info[:lines] <= 0

    meta = EXT_META[ext]
    color = if meta
      meta[:color]
    else
      c = FALLBACK_COLORS[fallback_idx % FALLBACK_COLORS.length]
      fallback_idx += 1
      c
    end
    label = meta ? meta[:label] : ".#{ext}"

    {
      "ext" => ext,
      "label" => label,
      "color" => color,
      "fg" => contrast_text(color),
      "files" => info[:files],
      "lines" => info[:lines],
    }
  end
  code_list.sort_by! { |item| -item["lines"] }

  commits = RepoGitStats.run_git(dest, "rev-list", "--count", "HEAD").strip.to_i
  branches = RepoGitStats.run_git(dest, "branch", "-r").lines.count { |l| !l.include?("->") && !l.strip.empty? }
  latest_hash = RepoGitStats.run_git(dest, "log", "-1", "--format=%H").strip
  latest_date = RepoGitStats.run_git(dest, "log", "-1", "--format=%cd", "--date=format:%d %b %Y").strip
  latest_message = RepoGitStats.run_git(dest, "log", "-1", "--format=%s").strip
  all_dates = RepoGitStats.run_git(dest, "log", "--format=%cs").lines.map(&:strip).reject(&:empty?)
  first_date = all_dates.last || ""

  edit_counts = Hash.new(0)
  RepoGitStats.run_git(dest, "log", "--pretty=format:", "--name-only").each_line do |line|
    name = line.strip
    edit_counts[name] += 1 unless name.empty?
  end
  most_edited = edit_counts.max_by { |_, count| count }
  git_extracted = RepoGitStats.extract(dest, repo_name: repo)

  total_bytes = workspace_bytes + git_bytes
  {
    "files" => {
      "total" => total_files,
      "folders" => folders.size,
    },
    "code" => code_list,
    "git" => {
      "commits" => commits,
      "branches" => [branches, 1].max,
      "first_date" => first_date,
      "latest_hash" => latest_hash,
      "latest_date" => latest_date,
      "latest_message" => latest_message,
    },
    "activity" => git_extracted["activity"],
    "contributors" => git_extracted["contributors"],
    "misc" => {
      "most_edited_file" => most_edited ? most_edited[0] : "n/a",
      "most_edited_count" => most_edited ? most_edited[1] : 0,
      "largest_file" => largest_file ? largest_file[:path] : "n/a",
      "largest_file_size" => human_size(largest_file ? largest_file[:size] : 0),
      "largest_non_media_file" => largest_non_media ? largest_non_media[:path] : "n/a",
      "largest_non_media_file_size" => human_size(largest_non_media ? largest_non_media[:size] : 0),
      "smallest_file" => smallest_file ? smallest_file[:path] : "n/a",
      "smallest_file_size" => human_size(smallest_file ? smallest_file[:size] : 0),
      "size_without_git" => human_size(workspace_bytes),
      "size_with_git" => human_size(total_bytes),
      "size_without_git_kb" => (workspace_bytes / 1024.0).round,
      "size_with_git_kb" => (total_bytes / 1024.0).round,
    },
  }
rescue StandardError => e
  warn "Warning: error processing #{repo}: #{e.message}"
  nil
end

ventures = YAML.safe_load(File.read(VENTURES_PATH)) || []
existing = File.exist?(OUTPUT_PATH) ? (YAML.safe_load(File.read(OUTPUT_PATH)) || {}) : {}
results = {}

repos = ventures.filter_map do |venture|
  repo = venture["repo"]
  repo && !repo.empty? ? repo : nil
end

Dir.mktmpdir("venture-stats-") do |tmp_dir|
  ScriptParallel.map(repos, max_threads: 4) { |repo| [repo, collect_repo_stats(repo, tmp_dir)] }.each do |repo, stats|
    if stats
      results[repo] = stats
      total_loc = stats["code"].sum { |c| c["lines"] }
      puts "#{repo}: #{stats['files']['total']} files, #{total_loc} loc, #{stats['git']['commits']} commits"
    elsif existing[repo]
      results[repo] = existing[repo]
      warn "Using cached stats for #{repo}"
    end
  end
end

header = "# Auto-generated by scripts/fetch_venture_stats.rb from _data/ventures.yml\n"
File.write(OUTPUT_PATH, header + YAML.dump(results))
puts "Wrote #{OUTPUT_PATH}"
