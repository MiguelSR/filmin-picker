# 🎬 Filmin Picker

**English** · [Español](README.es.md)

A bookmarklet that picks something to watch from your Filmin **"Ver después"** (watch later) list, based on how much time you have right now.

It runs inside `www.filmin.es` and reuses the session you already have open in your browser. **No credentials are stored, hardcoded or sent anywhere except to Filmin's own API.**

## Features

- Type the time you have (`90`, `1h30`, `2h`, `1h 45min`) or click a quick preset.
- Picks a random title from your list that fits in that time and is already available. Titles marked "coming soon" are skipped.
- **"Include shorts"** and **"Include series"** toggles (series use the duration of one episode).
- **Genre filter**: pick one or more genres (e.g. only Comedy, or Comedy + Thriller); a title qualifies if it matches any of them. Each genre shows how many titles you have.
- All filters are remembered.
- Shows duration, time left over, rating, director, countries, genres, synopsis and a link to the title page.
- Warns you when a title is about to leave the catalogue.
- "Another suggestion" never repeats a title. If nothing fits, it tells you the shortest available title.
- Caches the list for 1 hour per session and profile. "Reload list" forces a fresh download.

## Installation (Chrome)

1. Download or clone this repo and open [`bookmarklet/install.html`](bookmarklet/install.html) in Chrome.
2. Drag the red **🎬 Filmin Picker** button to your bookmarks bar (`⌘⇧B` / `Ctrl+Shift+B` shows it).
3. Go to [filmin.es](https://www.filmin.es/), make sure you're logged in, and click the bookmark.

To close the panel, press `Esc`, click outside it, or click the bookmark again.

## How it works

The Filmin web app authenticates against `uapi.filmin.es` with custom headers, which it builds from data available on the page. The bookmarklet does exactly the same, at click time:

| Header | Source |
|---|---|
| `X-Authorization-Session-Id` | `filmin_session` cookie |
| `X-Authorization-Remember-Me` | `remember_web_<hash>` cookie |
| `X-User-Profile-Id` | `window.USER_PROFILE_ID` |
| `X-Client-Id`, `X-Client-Version`, API URL | Config embedded in Filmin's public JS bundle, already loaded by the page |

It then pages through `GET /auth/watch-later` and does everything else locally.

This is why it **must run on filmin.es**: a page on any other domain cannot read Filmin's cookies, so it could never use your session.

## Development

There's no build step. The whole thing is two files:

- [`bookmarklet/picker.js`](bookmarklet/picker.js): the code. It only defines a `filminPicker()` function.
- [`bookmarklet/install.html`](bookmarklet/install.html): loads `picker.js` and turns that function into the `javascript:` link you drag to the bookmarks bar.

After editing `picker.js`, reload `install.html` and drag the button again to replace your bookmark.

## Limitations

- Tested only on Chrome. Some browsers, such as DuckDuckGo's, may not run `javascript:` bookmarks.
- This is an unofficial tool that relies on Filmin's private web API. If Filmin changes its cookie names, its bundle or the API, the bookmarklet may stop working.
- Personal project, not affiliated with Filmin.

## License

[MIT](LICENSE). It covers this project's code only, not Filmin's API, brand or content.
