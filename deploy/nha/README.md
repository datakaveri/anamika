# Installing Anamika on one server

Anamika anonymises tables (CSV, Excel, JSON). People use it in the browser. Everything runs on this one server, and nothing needs the internet once it is installed.

Three containers run:

| Container | What it does | Reachable from |
|---|---|---|
| `ui` | The website, https, sign-in page | Users, on port 443 |
| `server` | Receives files, runs the anonymisation, keeps results | Only the `ui` container |
| `assistant` | Suggests settings by asking your Qwen server | Only the `server` container |

## What you need

- Linux on x86_64 with Docker 24 or later and the Compose plugin
- 8 CPU cores, 32 GB memory, 200 GB free disk. No GPU.
- A host name for the site and an https certificate for it. Browsers only allow the in-browser encryption on https pages.
- The address, model name and, if used, API key of your Qwen server
- Network: users to this server on 443, and this server to the Qwen server on its port. Nothing else.

## Install

1. Unpack the bundle and load the images:

   ```
   tar xzf anamika-nha.tar.gz && cd anamika-nha
   sha256sum -c SHA256SUMS
   docker load -i images.tar.gz
   ```

2. Put the certificate in `certs/tls.crt` (with its intermediate certificates) and the key in `certs/tls.key`.

3. Copy `.env.example` to `.env`, fill it in, and run `chmod 600 .env`. The comments explain each setting.

4. Start it:

   ```
   docker compose up -d
   docker compose ps        # server and assistant become "healthy" within a minute
   ```

5. Create an account for each person. You are asked for the password, 12 characters or more:

   ```
   docker compose exec server python manage.py add NAME
   ```

6. Check that Qwen answers. `"available": true` is what you want:

   ```
   docker compose exec server python -c "import urllib.request as u; print(u.urlopen('http://assistant:5000/suggest-config/health').read().decode())"
   ```

7. Open `https://<SITE_NAME>/`, sign in, and run a small made-up table before any real one.

## Daily use

| Task | Command |
|---|---|
| List accounts | `docker compose exec server python manage.py list` |
| Remove an account | `docker compose exec server python manage.py remove NAME` |
| See what the server is doing | `docker compose logs -f server` |
| Stop / start | `docker compose down` / `docker compose up -d` |
| Renew the certificate | Replace the two files in `certs/`, then `docker compose restart ui` |

To update, load the new images and run `docker compose up -d`. A run in progress at that moment fails and has to be started again.

## What happens to the data

- The browser encrypts the file before sending it. The server decrypts it to anonymise it, so **people with administrator access to this server could read the data during a run**. Limit who has that access.
- The uploaded file and all working copies are deleted when the run ends, whether it succeeds or fails. They are deleted, not overwritten, so keep Docker's data folder on an encrypted disk.
- The result is stored encrypted for 72 hours (`OUTPUT_TTL_HOURS`), then deleted. Only the browser that started the run has the key: download the result there before clearing the browser's data.
- The assistant sends Qwen the column names and values from the first 10 rows. People who do not want that can choose "Manual Config", which sends nothing.

The `anamika_data` volume holds the accounts, the job list, the server's key and the encrypted results. `docker compose down -v` deletes it.

## Limits

- One run at a time. Others wait in a queue.
- CSV up to 2.5 GB, JSON up to 1 GB, Excel up to 25 MB. An Excel sheet holds at most 1,048,576 rows, so use CSV for larger tables.
- Free-text columns (remarks, notes) cannot be searched for names in this setup. Suppress those columns.
- The assistant's suggestion is a starting point. **Check every column before running**, above all the ones it lists as released unchanged: it does not yet propose generalising State, District or gender, or shortening dates.

## When something goes wrong

| What you see | What to do |
|---|---|
| The browser warns about the certificate | The certificate is not for `SITE_NAME`, or its intermediate certificates are missing from `tls.crt` |
| "The server could not be reached" on the run step | `docker compose ps`, then `docker compose logs server` |
| The assistant is unavailable | Repeat step 6. Check `LLM_BASE_URL`, `LLM_MODEL`, and that this server can reach that port |
| "The server ran out of memory during this run" | Raise `SERVER_MEMORY` in `.env`, then `docker compose up -d` |
| A run fails with another message | The page shows the reason. `docker compose logs server` has the details |
