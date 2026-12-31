---
layout: default
title: site.tech.geralt
toc: true
anchor: true
sidenav: true
collection: geralt-docs
---

# Geralt

{%
    include callout.html
    type="date-added"
    text="06-02-2023"
%}

{%
    include repo_bar.html
    repo="https://github.com/bsod2528/geralt/"
    stats="/pages/ventures/geralt/stats.html"
%}

Geralt is a Discord bot that I created to help manage servers and provide fun and useful features to users. Here you can find the documentation for Geralt, including how to set it up and use its commands.

Started off as a simple project to impress friends which later became a whole bot for learning!

<b>Development</b> and <b>deployment</b> has been stopped. Running the latest version of Geralt might yield in errors due to multiple updates being made to the discord.py library.
{:.warning}

## Setup

- Ensure you have <span class="cb">Python 3.8</span> or more, <span class="cb">PostgreSQL</span> and <span class="cb">Git</span> installed.
- Run <span class="cb">git clone https://github.com/bsod2528/Geralt.git</span>.
- Install required packages from <a href="/assets/geralt_requirements.txt">requirements.txt</a> in a <span class="cb">venv</span>.
- Setup all the tables in PostgreSQL database named <span class="cb">geralt</span> with any role from <a href="/assets/tables.sql">tables.sql</a>.
- Now simply open up the folder in your favourite IDE and run <span class="cb">geralt.py</span>.

{%
    include callout.html
    type="info"
    text="Default prefix is <span class='cb'>.g</span>."
%}

## Cogs Present
{%
    include collection_list.html
    collection="geralt-docs"
%}

{%
	include paginate.html
	back="/pages/ventures.html"
	next="/geralt-docs/developer.html"
	_back="Go Back"
	_next="Developer Cog"
%}
