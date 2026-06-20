# HireTrack

A macOS desktop app for managing your full-time job search. Track jobs you're considering, log applications, and use AI to find open roles — all in one place.

![HireTrack](icon.png)

## Features

- **Available Jobs** — Save roles you're interested in, filter by remote/hybrid/on-site, and track them before applying
- **Applied Jobs** — Log applications with status tracking (Applied → Phone Screen → Interview → Offer / Rejected / Ghosted)
- **AI Job Search** — Search for open roles using Claude (Anthropic API) or a local model via Ollama + Brave Search
- **Connected Platforms** — Log in to LinkedIn, Indeed, Glassdoor, and Dice so the AI can search them using your account for more results and salary data
- **Smart Filters** — Filter by experience level, employment type, tech stack, salary, date posted, and benefits. Senior/lead/staff titles are automatically excluded from entry-level searches.

## Requirements

- macOS
- Node.js + npm
- An [Anthropic API key](https://console.anthropic.com/settings/keys) (for AI search)
- Optional: [Ollama](https://ollama.com/download) + [Brave Search API key](https://brave.com/search/api/) for free local AI search

## Getting Started

```bash
# Install dependencies
make install

# Run in development mode
make dev

# Build and install to /Applications
make install-app
```

## Make Commands

| Command | Description |
|---|---|
| `make dev` | Run in development mode |
| `make build` | Build HireTrack.app |
| `make install-app` | Build and move to /Applications |
| `make open` | Open the built app |
| `make rebuild` | Clean, reinstall, and rebuild |
| `make reset-data` | Wipe all saved jobs, keys, and logins |

## AI Search Providers

**Anthropic (default)** — Uses Claude with built-in web search. Requires an API key. Haiku is the default model (~$0.05–0.15/search); Sonnet is available for higher quality results.

**Ollama (free/local)** — Runs entirely on your machine. Requires Ollama installed with a model pulled (e.g. `ollama pull llama3.2`) and a free Brave Search API key for web access.

## Data & Privacy

All data is stored locally on your machine at:

```
~/Library/Application Support/HireTrack/
```

- Job listings and application history are saved in localStorage
- Platform login sessions (LinkedIn, Indeed, etc.) are stored as local cookies
- API keys are stored locally and never transmitted anywhere except directly to the respective API

## Built With

- [Electron](https://electronjs.org/)
- [Anthropic Claude](https://anthropic.com/)
- [electron-builder](https://www.electron.build/)

## Author

Ben Eschman
