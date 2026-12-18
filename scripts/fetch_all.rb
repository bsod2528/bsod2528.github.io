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

t_all = Process.clock_gettime(Process::CLOCK_MONOTONIC)

dates_thread = Thread.new { run_script("scripts/fetch_venture_dates.rb") }
music_thread = Thread.new { run_script("scripts/fetch_music_stats.rb") }

# fetch_github_contributions.rb reads _data/venture_stats.yml written by fetch_venture_stats.rb.
run_script("scripts/fetch_venture_stats.rb")
contrib_thread = Thread.new { run_script("scripts/fetch_github_contributions.rb") }

[dates_thread, music_thread, contrib_thread].each(&:join)
total = Process.clock_gettime(Process::CLOCK_MONOTONIC) - t_all
puts "All data scripts finished in #{format('%.2fs', total)}."
