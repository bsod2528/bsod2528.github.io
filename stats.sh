#!/bin/bash

OUT="_data/site_stats.yml"
mkdir -p _data

yaml_escape() {
    printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

total_files=$(find . -path "./_site" -prune -o -path "./.jekyll-cache" -prune -o -path "./.git" -prune -o -type f -print | wc -l | tr -d '[:space:]')
total_folders=$(find . -path "./_site" -prune -o -path "./.jekyll-cache" -prune -o -path "./.git" -prune -o -mindepth 1 -type d -print | wc -l | tr -d '[:space:]')

cat <<EOF > "$OUT"
files:
  total: ${total_files:-0}
  folders: ${total_folders:-0}
code:
EOF

emit_code() {
    local ext=$1
    local badge=$2
    local color=$3
    local count=$(find . -path "./_site" -prune -o -path "./.jekyll-cache" -prune -o -path "./.git" -prune -o -type f -name "*.$ext" -exec cat {} + 2>/dev/null | wc -l | tr -d '[:space:]')
    local files=$(find . -path "./_site" -prune -o -path "./.jekyll-cache" -prune -o -path "./.git" -prune -o -type f -name "*.$ext" -print | wc -l | tr -d '[:space:]')

    cat <<EOF >> "$OUT"
  - ext: $ext
    label: ".$ext"
    badge: $badge
    color: "$color"
    files: ${files:-0}
    lines: ${count:-0}
EOF
}

emit_code "md"   "md"    "#083fa1"
emit_code "html" "html"  "#e34c26"
emit_code "scss" "scss"  "#c6538c"
emit_code "js"   "js"    "#f1e05a"
emit_code "yml"  "yml"   "#cb171e"
emit_code "txt"  "cb"    "#6b6578"
emit_code "sql"  "sql"   "#e38c00"
emit_code "sh"   "shell" "#89e051"

emit_media() {
    local ext=$1
    local label=$2
    local count=$(find . -path "./_site" -prune -o -path "./.jekyll-cache" -prune -o -path "./.git" -prune -o -type f -iname "*.$ext" -print | wc -l | tr -d '[:space:]')
    cat <<EOF >> "$OUT"
    - label: $label
      count: ${count:-0}
EOF
}

cat <<EOF >> "$OUT"
media:
  images:
EOF
emit_media "png"  "PNG"
emit_media "jpg"  "JPG"
emit_media "jpeg" "JPEG"
emit_media "gif"  "GIF"
emit_media "svg"  "SVG"
emit_media "webp" "WebP"

cat <<EOF >> "$OUT"
  video:
EOF
emit_media "mp4" "MP4"
emit_media "mov" "MOV"

cat <<EOF >> "$OUT"
  audio:
EOF
emit_media "mp3" "MP3"
emit_media "wav" "WAV"

if [ -d ".git" ]; then
    total_commits=$(git rev-list --count HEAD | tr -d '[:space:]')
    total_branches=$(git branch -r | wc -l | tr -d '[:space:]')
    latest_commit_hash=$(git log -1 --format="%H")
    latest_commit_message=$(yaml_escape "$(git log -1 --format="%s")")
    latest_commit_date=$(yaml_escape "$(git log -1 --format="%cd")")

    most_edited_file=$(git log --pretty=format: --name-only | grep -v "^$" | sort | uniq -c | sort -rn | head -1)
    most_edited_count=$(printf '%s\n' "$most_edited_file" | awk '{print $1}' | tr -d '[:space:]')
    most_edited_name=$(yaml_escape "$(printf '%s\n' "$most_edited_file" | awk '{$1=""; print substr($0,2)}')")

    cat <<EOF >> "$OUT"
git:
  commits: ${total_commits:-0}
  branches: ${total_branches:-0}
  latest_hash: "$latest_commit_hash"
  latest_date: "$latest_commit_date"
  latest_message: "$latest_commit_message"
EOF
else
    most_edited_count=0
    most_edited_name="n/a"

    cat <<EOF >> "$OUT"
git:
  commits: 0
  branches: 0
  latest_hash: ""
  latest_date: ""
  latest_message: "Not a Git repository."
EOF
fi

largest_file=$(find . -path "./_site" -prune -o -path "./.jekyll-cache" -prune -o -path "./.git" -prune -o -type f -exec du -b {} + | sort -rn | head -1 | cut -f2-)
if [ -n "$largest_file" ]; then
    largest_file_size=$(du -h "$largest_file" 2>/dev/null | cut -f1)
else
    largest_file="n/a"
    largest_file_size="0"
fi

largest_non_media_file=$(find . \
  -path "./_site" -prune -o \
  -path "./.jekyll-cache" -prune -o \
  -path "./.git" -prune -o \
  -type f \
  -not -iname "*.jpg" \
  -not -iname "*.jpeg" \
  -not -iname "*.png" \
  -not -iname "*.gif" \
  -not -iname "*.mp4" \
  -not -iname "*.mp3" \
  -not -iname "*.mov" \
  -not -iname "*.wav" \
  -not -iname "*.webp" \
  -not -iname "*.svg" \
  -exec du -b {} + | sort -rn | head -n 1 | cut -f2-)
if [ -n "$largest_non_media_file" ]; then
    largest_non_media_file_size=$(du -h "$largest_non_media_file" 2>/dev/null | cut -f1)
else
    largest_non_media_file="n/a"
    largest_non_media_file_size="0"
fi

smallest_file=$(find . -path "./_site" -prune -o -path "./.jekyll-cache" -prune -o -path "./.git" -prune -o -type f -not -empty -exec du -b {} + | sort -n | head -1 | cut -f2-)
if [ -n "$smallest_file" ]; then
    smallest_file_size=$(du -h "$smallest_file" 2>/dev/null | cut -f1)
else
    smallest_file="n/a"
    smallest_file_size="0"
fi

total_size=$(du -sh --exclude=.git --exclude=_site --exclude=.jekyll-cache . | cut -f1)
full_size=$(du -sh --exclude=_site --exclude=.jekyll-cache . | cut -f1)
total_size_kb=$(du -sk --exclude=.git --exclude=_site --exclude=.jekyll-cache . | cut -f1)
full_size_kb=$(du -sk --exclude=_site --exclude=.jekyll-cache . | cut -f1)

cat <<EOF >> "$OUT"
misc:
  most_edited_file: "${most_edited_name:-n/a}"
  most_edited_count: ${most_edited_count:-0}
  largest_file: "$(yaml_escape "$largest_file")"
  largest_file_size: "${largest_file_size:-0}"
  largest_non_media_file: "$(yaml_escape "$largest_non_media_file")"
  largest_non_media_file_size: "${largest_non_media_file_size:-0}"
  smallest_file: "$(yaml_escape "$smallest_file")"
  smallest_file_size: "${smallest_file_size:-0}"
  size_without_git: "${total_size:-0}"
  size_with_git: "${full_size:-0}"
  size_without_git_kb: ${total_size_kb:-0}
  size_with_git_kb: ${full_size_kb:-0}
EOF

echo "Done! Open 'http://127.0.0.1:4000/pages/stats.html' to see your stats."
