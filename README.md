# ytdl-webgui

![Add page screenshot](docs/screenshot.png)

A tiny, mobile-friendly web UI for one job: adding or removing channel/video
subscriptions in a [ytdl-sub](https://github.com/jmbannon/ytdl-sub)
`subscriptions.yaml` file. If you run ytdl-sub headlessly to pull YouTube
channels into a Jellyfin (or similar) library, you've probably found
yourself opening a full code editor (e.g. code-server) on your phone just to
add one line to a YAML list. This replaces that editor with two screens:
an add page (a mode toggle for "Video" vs "Channel" - video is the default -
a URL, and - for channels - a group) and a manage page listing what's
already there with a remove button next to each entry. Nothing else.

Neither mode ever asks you to type a name - it's resolved from the URL
automatically at submit time in both cases (falling back to the raw URL
if resolution fails, rather than blocking the add). Adding a single video is
deliberately just one input - paste the video URL, submit, done - its title
is resolved
automatically and it's filed into a fixed "Single Videos" group.

## Configuration

All configuration is via environment variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `SUBSCRIPTIONS_PATH` | `/config/subscriptions.yaml` | Path to the ytdl-sub subscriptions file to read/write. |
| `PRESET_NAME` | `Jellyfin TV Show by Date` | The top-level preset key in the YAML file under which groups live. |
| `GROUP_MODIFIER` | `Only Recent` | The `| Modifier` suffix appended when this app creates a brand-new group. |
| `SINGLE_VIDEO_GROUP_NAME` | `Single Videos` | Display name of the fixed group that video-mode adds go into. Never gets the `GROUP_MODIFIER` suffix, even when first created - a recency filter is meaningless for a single hand-picked video. |
| `PORT` | `3000` | Port the web server listens on. |

## Running it

With Docker Compose, alongside your existing ytdl-sub container:

```bash
cp docker-compose.example.yml docker-compose.yml
# edit the volume path in docker-compose.yml to point at the same
# config directory your ytdl-sub container uses
docker compose up -d --build
```

Point the volume mount at the exact same host directory (or named volume)
that your ytdl-sub container mounts as its own `/config` — both containers
need to see the same `subscriptions.yaml`. This app only edits that file;
ytdl-sub itself (running separately, on its own schedule) is what actually
downloads anything.

### Triggering a download right after adding something

Every successful add also touches a `.trigger-download` marker file next to
`subscriptions.yaml`. This app never talks to Docker or runs anything itself
— it's purely a marker on a file it already has write access to. To actually
act on it, add a frequent, cheap watcher to your **ytdl-sub** container (not
this app) that checks for the marker every couple of minutes and only runs a
real `ytdl-sub sub` pass when it's present — see
[`examples/ytdl-sub-watcher-init.sh`](examples/ytdl-sub-watcher-init.sh),
meant to be mounted into your ytdl-sub container at
`/custom-cont-init.d/watcher-init.sh` (that hook runs once per container
start, after the image's own cron setup, so a manually-appended crontab line
doesn't get silently wiped out by the next restart/update). Without this,
everything still works — new entries just wait for ytdl-sub's normal
schedule instead of being picked up within a couple of minutes.

Without Docker, it's just a small Node app:

```bash
npm install
SUBSCRIPTIONS_PATH=/path/to/subscriptions.yaml node server.js
```

## No authentication - read this

This app has **no login, no accounts, no auth of any kind**. Anyone who can
reach it on the network can add or delete entries. That's a deliberate
choice to keep it simple, on the assumption it only ever runs on a private
LAN. Do not expose it to the public internet. Put it behind your own
network boundary (local-only network, VPN such as Tailscale/WireGuard, or a
reverse proxy that adds its own auth) if you need remote access.

## The YAML file

ytdl-sub subscription files look roughly like this (names/URLs below are
placeholders, not real channels):

```yaml
__preset__:
  overrides:
    tv_show_directory: "/tv_shows"
    only_recent_date_range: "2months"
    only_recent_max_files: 1

Jellyfin TV Show by Date:
  = Cooking | Only Recent:
    "Example Channel": "https://www.youtube.com/@example"
    "Another Example": "https://www.youtube.com/watch?v=example123"

  = Woodworking | Only Recent:
    "Some Workshop": "https://www.youtube.com/@someworkshop"
```

- `__preset__` holds global overrides and is left untouched by this app.
- The other top-level key (configurable via `PRESET_NAME`) contains the
  "genre groups". Each group's key starts with `= `, followed by a display
  name, followed by zero or more `| Modifier` suffixes (in practice,
  always `| Only Recent` today). New groups created through this UI get the
  `GROUP_MODIFIER` suffix appended, *except* the fixed `SINGLE_VIDEO_GROUP_NAME`
  group used by video-mode adds, which is created with no modifier suffix
  at all.
- Under each group, each key is an entry's display name and the value is
  its URL — either a specific video URL or a channel URL both work
  identically as far as ytdl-sub and this app are concerned.

This app only ever reads/writes single-URL-per-name entries. ytdl-sub's
format technically also allows a list of URLs as a value; if present, this
app will display it (joined into one string) but treats it as read-only —
editing through the form always writes back a single URL.
