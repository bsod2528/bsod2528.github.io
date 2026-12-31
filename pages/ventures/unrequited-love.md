---
layout: default
title: site.music.unrequited-love
toc: true
anchor: true
sidenav: false
collection: unrequited-love
music: release
release_title: "unrequited love"
release_kicker: "latest release · debut ep"
release_subtitle: "4 tracks · out on all platforms"
release_date: 2026-05-20
cover: /assets/images/music/unrequited_love.png
cover_alt: "unrequited love EP cover"
accent: "#9a63ff"
is_new: true
new_order: 3
new_title: "📄 unrequited-love"
new_label: "music · ep"
new_date: "2026-05-20"
snippets:
  - src: "music/snippets/unrequited-love/whispers-of-a-bond-untold-snippet.wav"
    title: "#01 — whispers of a bond untold"
    subtitle: "unrequited love · preview"
    page_url: "/unrequited-love/wbu.html"
    spotify: "https://open.spotify.com/track/3fGpK7O92BXS5ngOWm0u8t"
    youtube: "https://music.youtube.com/watch?v=gF1kaRTX3ZM"
    apple: "https://music.apple.com/in/album/unrequited-love-ep/1895156810"
    tidal: "https://tidal.com/album/518176351/u"
  - src: "music/snippets/unrequited-love/awkward-distance-snippet.wav"
    title: "#02 — awkward distance (feat. nshanted)"
    subtitle: "unrequited love · preview"
    page_url: "/unrequited-love/ad.html"
    spotify: "https://open.spotify.com/track/5ZAiNvc9chnMITAiuwjHru"
    youtube: "https://music.youtube.com/watch?v=tyqHKsXYsiY"
    apple: "https://music.apple.com/in/album/unrequited-love-ep/1895156810"
    tidal: "https://tidal.com/album/518176351/u"
  - src: "music/snippets/unrequited-love/what-if-snippet.wav"
    title: "#03 — what if"
    subtitle: "unrequited love · preview"
    page_url: "/unrequited-love/wi.html"
    spotify: "https://open.spotify.com/track/404s4ConZZJPrgZxnwjiRN"
    youtube: "https://music.youtube.com/watch?v=tNy_1RYMdew"
    apple: "https://music.apple.com/in/album/unrequited-love-ep/1895156810"
    tidal: "https://tidal.com/album/518176351/u"
  - src: "music/snippets/unrequited-love/you_ending_snippet.mp3"
    title: "#04 — you"
    subtitle: "unrequited love · preview"
    page_url: "/unrequited-love/you.html"
    spotify: "https://open.spotify.com/track/3yIUl8wAJ5YC9L6QWE1zAX"
    youtube: "https://music.youtube.com/watch?v=2XTOWJNug5M"
    apple: "https://music.apple.com/in/album/unrequited-love-ep/1895156810"
    tidal: "https://tidal.com/album/518176351/u"
---
{%
    include callout.html
    type="info"
    text="Bandcamp is still being setup!"
%}

{% capture release_note %}I'm glad to announce the release of my debut EP named <strong>unrequited love</strong>. Released on 20-05-2026 (dd-mm-yyyy)! Heheh.{% endcapture %}
{%
    include music_hero.html
    cover="/assets/images/music/unrequited_love.png"
    cover_alt="unrequited love EP cover"
    artist="imav"
    suffix="debut ep"
    id="unrequited-love"
    title="unrequited love"
    started="oct 2022"
    released="20 may 2026"
    track_label="tracks"
    track_val="4"
    status="out on all streaming platforms"
    note=release_note
    link1_url="/2026/06/09/blog-19.html"
    link1_text="read the release blog"
    link2_url="/pages/ventures/you.html"
    link2_text="lead single: you"
%}

## Streaming Links
Don't forget to follow me, like, save, and share the songs {% include emote.html name="pray" %}

{%
    include music_platforms.html
    spotify="https://open.spotify.com/album/45alOs7RNrRLIcg5GJ6Ab7"
    youtube="https://www.youtube.com/watch?v=gF1kaRTX3ZM&list=OLAK5uy_lLh5QLenn64E4AYxq0nReedtJHcuNEb2Y"
    apple="https://music.apple.com/in/album/unrequited-love-ep/1895156810"
    tidal="https://tidal.com/album/518176351/u"
%}

## Tracklist & Lyrics
{%
    include music_tracklist.html
    collection="unrequited-love"
%}

## Snippets
{% for sn in page.snippets %}
{%
    include music_player.html
    src=sn.src
    protected=true
    title=sn.title
    subtitle=sn.subtitle
    page_url=sn.page_url
    spotify=sn.spotify
    youtube=sn.youtube
    apple=sn.apple
    tidal=sn.tidal
%}
{% endfor %}

## Stats
{%
    include music_stats.html
    embedded=true
%}
