# Dashboard

A private dashboard for your plans, notes, money and collections. Everything is encrypted on your device before it's saved.

Open it at **https://mliog.github.io/My-dashboard/** on any phone or computer.

## Desktop app

A few things need the dashboard app running on a Windows PC, because a website can't reach your computer or your home network on its own:

- An AI that runs on your own PC (Ollama)
- Steam, your calendar and Home Assistant
- Controlling your PC from your phone

### Install it

1. Install [Node.js](https://nodejs.org) (the LTS version).
2. For the AI, also install [Ollama](https://ollama.com/download), then download a model in PowerShell:
   ```
   ollama pull qwen3.5:9b
   ```
3. [Download this project as a ZIP](https://github.com/MLIOG/My-dashboard/archive/refs/heads/main.zip) and unzip it somewhere you'll keep it.
4. Double-click **Start Dashboard.bat**. The dashboard opens at http://localhost:4321.
5. Sign in with the same account and passphrase as on your phone. Keep the black window open while you use it.

The app only accepts connections from your own PC. To update it, download the ZIP again and replace the old files.
