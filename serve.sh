#!/bin/bash

./stats.sh &
STATS_PID=$!
ruby scripts/fetch_all.rb
wait "$STATS_PID"
bundle exec jekyll serve --livereload
