#!/usr/bin/env ruby
# frozen_string_literal: true

require "open3"
require "rbconfig"

ROOT = File.expand_path("..", __dir__)
RUBY = RbConfig.ruby
ENV_VARS = { "GITHUB_TOKEN" => ENV["GITHUB_TOKEN"].to_s }.freeze
IO_LOCK = Mutex.new

def run_script(rel_path)
  t0 = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  out, status = Open3.capture2e(ENV_VARS, RUBY, File.join(ROOT, rel_path))
  elapsed = Process.clock_gettime(Process::CLOCK_MONOTONIC) - t0
  IO_LOCK.synchronize do
    puts "==> #{rel_path} (#{format('%.2fs', elapsed)})"
    puts out unless out.strip.empty?
  end
  unless status.success?
    raise "#{rel_path} failed with exit code #{status.exitstatus}"
  end
end

def ensure_pillow(py)
  system(py, "-c", "import PIL", out: File::NULL, err: File::NULL)
end

def run_media_cover
  script = File.join(ROOT, "scripts/generate_media_cover.py")
  py = %w[python3 python].find { |cmd| system(cmd, "--version", out: File::NULL, err: File::NULL) }
  unless py
    warn "Skipping media cover generation: Python 3 not found. Using the checked-in cover images."
    return
  end

  unless ensure_pillow(py)
    warn "Skipping media cover generation: Pillow is not installed. Using the checked-in cover images. " \
         "To regenerate locally, run: #{py} -m pip install --require-hashes -r scripts/requirements-media-cover.txt"
    return
  end

  t0 = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  out, status = Open3.capture2e(py, script)
  elapsed = Process.clock_gettime(Process::CLOCK_MONOTONIC) - t0
  IO_LOCK.synchronize do
    puts "==> scripts/generate_media_cover.py (#{format('%.2fs', elapsed)})"
    puts out unless out.strip.empty?
  end
  raise "scripts/generate_media_cover.py failed with exit code #{status.exitstatus}" unless status.success?
end

t_all = Process.clock_gettime(Process::CLOCK_MONOTONIC)

dates_thread = Thread.new { run_script("scripts/fetch_venture_dates.rb") }
music_thread = Thread.new { run_script("scripts/fetch_music_stats.rb") }
cover_thread = Thread.new { run_media_cover }

# fetch_github_contributions.rb reads _data/venture_stats.yml written by fetch_venture_stats.rb.
run_script("scripts/fetch_venture_stats.rb")
contrib_thread = Thread.new { run_script("scripts/fetch_github_contributions.rb") }

[dates_thread, music_thread, cover_thread, contrib_thread].each(&:join)
total = Process.clock_gettime(Process::CLOCK_MONOTONIC) - t_all
puts "All data scripts finished in #{format('%.2fs', total)}."
