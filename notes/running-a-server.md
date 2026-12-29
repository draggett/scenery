# Running the server

**For yourself.** `python3 py/serve.py` in the project's folder, then `http://localhost:8770/scenery/scene-player.html?scene=park`. It needs Python 3.9 or later and nothing else. It serves the folder *above* the project, so put the project in a folder of its own, named `scenery`. Only this machine can reach it. A port can be given: `python3 py/serve.py 8080`.

**With voices.** `pip install aiortc numpy`, and start it again. For more than a few dozen people it can use a [LiveKit](https://livekit.io) server instead (`speed-and-scale.md`; `py/voices.py`).

**On your own network.** `--lan` lets other machines in the house join. Browsers allow WebGPU, cameras and microphones only on `localhost` or over HTTPS, so for real use put a proxy with a certificate in front, as below.

**For others, over the internet.** Browsers -> a proxy that adds HTTPS and a password (such as [Caddy](https://caddyserver.com)) -> `python3 py/serve.py 8770 .. --public --public-host=<your address>`.

- `--public` serves only the pages and the figures: no scripts, notes or folder listings. It still listens only on this machine, so nobody can go round the proxy.
- **The proxy must set the header `X-Role`** to the name people signed in with, and replace any that a browser sends. Without it, everyone is an administrator.
- An administrator's password is set with `python3 py/serve.py 8770 .. --set-admin-password`; accounts for people who add to the pose tool's library with `--set-mail` or `--invite=NAME`.
- Voices need their UDP ports open: `py/audio_hub.py` and `py/voices.py` say which.

**Before you invite people you don't know:** there is no way yet to mute, block or report someone. The server also trusts what each visitor's page tells it, so someone who changes their page could listen where they shouldn't (`looking-ahead.md`). Invite adults you know, and have someone there who can stop the server.
