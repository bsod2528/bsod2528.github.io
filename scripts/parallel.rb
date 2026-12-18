# frozen_string_literal: true

module ScriptParallel
  module_function

  def map(items, max_threads: 6)
    arr = items.to_a
    return [] if arr.empty?

    results = Array.new(arr.size)
    queue = Queue.new
    arr.each_with_index { |item, idx| queue << [item, idx] }

    count = [max_threads, arr.size].min
    threads = Array.new(count) do
      Thread.new do
        loop do
          pair = begin
            queue.pop(true)
          rescue ThreadError
            nil
          end
          break unless pair

          item, idx = pair
          results[idx] = yield(item)
        end
      end
    end
    threads.each(&:join)
    results
  end
end
