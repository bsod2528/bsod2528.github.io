---
layout: default
title: site.blog
toc: false
anchor: false
sidenav: false
graph_preview: true
---
# Blogs

{% 
    include callout.html 
    type="info" 
    text='The listed blogs are the latest 3, check out <a href="/pages/archive.html">Archives</a> to check out all the blogs I&#39;ve written.' 
%}

{% 
    include callout.html 
    type="info" 
    text='If you want to see the tags and stuff, click here: <a href="/pages/tags.html">Tags</a>' 
%}

I don't check grammer here (hehe). I just type whatever I feel that's the whole point of a blog.

{% 
    include blog_feed.html 
    limit=3 
%}
