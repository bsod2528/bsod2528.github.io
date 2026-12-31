---
layout: default
title: site.music.you
toc: true
anchor: true
sidenav: false
music: release
release_title: "you"
release_kicker: "debut single · track 04"
release_subtitle: "out on all streaming platforms"
release_date: 2026-04-24
cover: /assets/images/music/you_cover.png
cover_alt: "you single cover"
accent: "#ff869a"
snippets:
  - src: "music/snippets/unrequited-love/you_ending_snippet.mp3"
    title: "snippet 01 — ending"
    subtitle: "you · preview"
    page_url: "/pages/ventures/you.html"
    youtube: "https://music.youtube.com/watch?v=98tWE9E7BH8"
    spotify: "https://open.spotify.com/album/2ATQBiPoVuSogAdMz0utgj"
    apple: "https://music.apple.com/us/song/you/1887411732"
    tidal: "https://tidal.com/track/509537626/u"
  - src: "music/snippets/unrequited-love/you_snippet_2.mp3"
    title: "snippet 02 — alternate cut"
    subtitle: "you · preview"
    page_url: "/pages/ventures/you.html"
    youtube: "https://music.youtube.com/watch?v=98tWE9E7BH8"
    spotify: "https://open.spotify.com/album/2ATQBiPoVuSogAdMz0utgj"
    apple: "https://music.apple.com/us/song/you/1887411732"
    tidal: "https://tidal.com/track/509537626/u"
---
{%
    include callout.html
    type="info"
    text="Bandcamp is still being setup so kindly do wait!"
%}

{% capture release_note %}I'm glad to announce the release of my first ever single named <strong>you</strong> — the 4th track on <a href="/pages/ventures/unrequited-love.html">unrequited love</a>. Released on 24-04-2026 (dd-mm-yyyy)! Heheh.{% endcapture %}
{%
    include music_hero.html
    cover="/assets/images/music/you_cover.png"
    cover_alt="you single cover"
    artist="imav"
    suffix="single"
    id="you"
    title="you"
    started="oct 2022"
    released="24 apr 2026"
    track_label="track"
    track_val="04 on unrequited love"
    status="out on all streaming platforms"
    note=release_note
    link1_url="/unrequited-love/you.html"
    link1_text="lyrics & credits"
    link2_url="/pages/ventures/unrequited-love.html"
    link2_text="ep home page"
%}

## Streaming Links
{%
    include music_platforms.html
    youtube="https://music.youtube.com/watch?v=98tWE9E7BH8&si=TmZBPJ0Fw_EtGMlR"
    spotify="https://open.spotify.com/album/2ATQBiPoVuSogAdMz0utgj?si=6a997d96399e478b"
    apple="https://music.apple.com/us/song/you/1887411732"
    tidal="https://tidal.com/track/509537626/u"
%}

## Snippets
{% for sn in page.snippets %}
{%
    include music_player.html
    src=sn.src
    protected=true
    title=sn.title
    subtitle=sn.subtitle
    youtube=sn.youtube
    spotify=sn.spotify
    apple=sn.apple
    tidal=sn.tidal
%}
{% endfor %}

## Stats
{%
    include music_stats.html
    embedded=true
%}
