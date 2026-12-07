# ieltscal

Compare IDP IELTS test dates, centers, and live **LRW (Listening / Reading / Writing)** + **Speaking** seat availability across cities in one calendar — built as a 100% static client-side app for GitHub Pages.

Live URL (once GitHub Pages is enabled): **https://amirkhaki.github.io/ieltscal/**

## Features

- **Multi-City & Cross-Country Calendar**: Compare centers across cities like Istanbul (European & Asian sides), Van, Ankara, Izmir, Antalya, Yerevan, Baku, and 60+ countries worldwide.
- **Live LRW + Speaking Verification**: Automatically checks IDP's Speaking slots for the active month (filtering out slots that overlap the LRW session window) and highlights sessions where LRW has seats left but Speaking has `0` slots.
- **Multiple Views**:
  - **Calendar**: Monthly grid showing open centers and remaining seats directly on each date.
  - **Center × Date**: Matrix comparing all active centers side-by-side across open dates.
  - **Agenda**: Chronological breakdown of open dates and center sessions.
- **Date Inspector & Direct Booking**: View venue addresses, session times, LRW seat bars, open Speaking times, fees, and direct **Book on IDP ↗** links.
- **Zero-Backend `localStorage` Caching**: Bounded LRU cache in `localStorage` (24h for the global country/city directory, 5m for LRW & Speaking availability), with a manual **Refresh** button.

## Running Locally

Serve the repository folder with any static file server:

```bash
python3 -m http.server 8080
```

Then open `http://127.0.0.1:8080`.

## Deploying on GitHub Pages

1. Commit and push the files to `main`.
2. In your GitHub repository, open **Settings → Pages**.
3. Under **Build and deployment**, select **Deploy from a branch**, choose `main` and `/ (root)`, then click **Save**.
4. Your site will be available at `https://amirkhaki.github.io/ieltscal/`.
