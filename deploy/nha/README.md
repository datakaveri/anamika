# Deploying Anamika

Anamika anonymises tables (CSV, Excel, JSON). People use it in the browser. It runs entirely on your own infrastructure, and needs no internet access once it is installed.

You can deploy it in two ways, with the same three container images:

| | Docker Compose | Kubernetes |
|---|---|---|
| Choose it when | You have one Linux server and want the simplest setup | You already run a cluster and want Anamika in it |
| Files | `docker-compose.yml`, `.env` | the `k8s` folder |
| Steps | [Option A](#option-a-docker-compose) | [Option B](#option-b-kubernetes) |

Both run one job at a time.

**Contents:** [How it fits together](#how-it-fits-together) · [What you need](#what-you-need) · [Unpack](#unpack-the-package) · [Option A: Docker Compose](#option-a-docker-compose) · [Option B: Kubernetes](#option-b-kubernetes) · [After installing](#after-installing) · [Running it](#running-it) · [Settings](#settings) · [Claims table](#settings-file-for-the-claims-table) · [What happens to the data](#what-happens-to-the-data) · [Limits](#limits) · [Problems](#when-something-goes-wrong)

## How it fits together

```
users --https--> ui --> server --> assistant --> your Qwen server
                          |
                     data volume
```

| Container | What it does | Reachable from | Stores data |
|---|---|---|---|
| `ui` | The website, https and the sign-in page. Passes `/api/` to the server | Users, on port 443 | No |
| `server` | Receives files, runs the anonymisation, keeps results | Only `ui` | Yes, on the volume |
| `assistant` | Suggests settings by asking your Qwen server. Holds no model | Only `server` | No |

## What you need

For both options:

- x86_64 machines. No GPU.
- For the `server` container: 1 CPU core or more and up to 16 GB of memory. The other two need about 1 GB together.
- 200 GB of disk, encrypted
- A host name for the site and an https certificate for it. Browsers only allow the in-browser encryption on https pages.
- The address, model name and, if used, API key of a Qwen server. This can come later: until then everything works except the assistant's suggestions.
- Network: users to Anamika on port 443, and Anamika to the Qwen server on its port. Nothing else.

For Docker Compose:

- One Linux server. We suggest 8 cores and 32 GB of memory.
- Docker 24 or later with the Compose plugin, from Docker's own packages or the Linux distribution's. The snap version does not work: it refuses a security setting these containers use, and they keep restarting with "operation not permitted".

For Kubernetes:

- `kubectl` 1.27 or later, and rights to create a namespace, or an existing one called `anamika`
- A node with 8 GB of memory free for the `server` pod, which may use up to 16 GB
- A `ReadWriteOnce` volume on block storage. **Not NFS**: the job list is a SQLite file, which needs real file locks.
- A network plugin that enforces NetworkPolicy, such as Calico or Cilium
- An internal image registry the nodes can pull from

## Unpack the package

```
tar xzf anamika-nha.tar.gz && cd anamika-nha
sha256sum -c SHA256SUMS
docker load -i images.tar.gz
```

Then follow option A or option B, and continue with [After installing](#after-installing).

## Option A: Docker Compose

1. Put the certificate in `certs/tls.crt` (with its intermediate certificates) and the key in `certs/tls.key`.

2. Copy `.env.example` to `.env`, fill it in, and run `chmod 600 .env`. See [Settings](#settings).

3. Start it:

   ```
   docker compose up -d
   docker compose ps        # server and assistant become "healthy" within a minute
   ```

## Option B: Kubernetes

1. Push the three images to your registry:

   ```
   for i in ui server assistant; do
     docker tag anamika-$i:nha REGISTRY/anamika-$i:nha
     docker push REGISTRY/anamika-$i:nha
   done
   ```

2. Edit these files in the `k8s` folder:

   | File | What to set |
   |---|---|
   | `kustomization.yaml` | Your registry, three times |
   | `settings.env` | The site name and the Qwen server. See [Settings](#settings) |
   | `server.yaml` | `storageClassName`, if the default class is not block storage |
   | `network-policy.yaml` | In the last rule, the address of the Qwen server. As delivered, the `assistant` pod may connect to any address |

3. Create the namespace and the certificate secret. `tls.crt` must include the intermediate certificates.

   ```
   kubectl apply -f k8s/namespace.yaml
   kubectl -n anamika create secret tls anamika-tls --cert=tls.crt --key=tls.key
   ```

   Only if they apply to you:

   ```
   # Qwen needs an API key
   kubectl -n anamika create secret generic anamika-model --from-literal=LLM_API_KEY=...
   # Qwen has an internal https certificate; also uncomment LLM_CA_BUNDLE in assistant.yaml
   kubectl -n anamika create secret generic anamika-model-ca --from-file=ca.crt
   # the registry needs a sign-in
   kubectl -n anamika create secret docker-registry regcred --docker-server=... --docker-username=... --docker-password=...
   kubectl -n anamika patch serviceaccount default -p '{"imagePullSecrets":[{"name":"regcred"}]}'
   ```

4. Choose how users reach it:

   - **LoadBalancer (as delivered):** the `ui` Service gets its own address. Point the host name at it.
   - **ingress-nginx:** in `ui.yaml` change the Service type to `ClusterIP`, uncomment `ingress-nginx.yaml` in `kustomization.yaml`, and set the three host names in that file.
   - **Another ingress or gateway:** the site needs its own host name. It does not work under a path of another site. The ingress must connect to the `ui` Service with https and send the host name (SNI), accept request bodies of 100 MB, and wait 15 minutes for an answer.

5. Start it:

   ```
   kubectl apply -k k8s
   kubectl -n anamika get pods        # all three become Ready, usually within a minute
   ```

Before you start it on a shared cluster, check these three things:

- **Backups:** a cluster-wide backup tool such as Velero copies the volume, and with it patient rows and results that should have been deleted. Exclude it. For Velero, put the label `velero.io/exclude-from-backup=true` on the volume claim **and** on the volume it creates.
- **Tracing add-ons:** some, such as CloudWatch Application Signals, put their own program into every new pod. The namespace's security level blocks that, and no pod starts ("violates PodSecurity"). Turn it off for these Deployments, for example with the pod annotations `instrumentation.opentelemetry.io/inject-python: "false"`, and the same for `java`, `nodejs` and `dotnet`.
- **Memory:** set the `server` pod's memory request equal to its limit, so that it cannot take memory from other apps. 8 GB is enough for 5 million rows.

**Keep `server` at one replica**, and do not add an autoscaler. Two pods could start the same job twice.

## After installing

These commands run inside the `server` container. Put the prefix for your setup in place of `SERVER`:

| Setup | `SERVER` |
|---|---|
| Docker Compose | `docker compose exec server` |
| Kubernetes | `kubectl -n anamika exec -it deploy/server --` |

1. Create an account for each person. You are asked for the password, 12 characters or more:

   ```
   SERVER python manage.py add NAME
   ```

2. Check that Qwen answers. You want `"available":true`:

   ```
   SERVER python -c "import urllib.request as u; print(u.urlopen('http://assistant:5000/suggest-config/health').read().decode())"
   ```

3. Check that the server cannot reach other systems. This must fail with an error. Use the address of any machine and port that you know answers:

   ```
   SERVER python -c "import socket; socket.create_connection(('ADDRESS', 443), 3); print('open')"
   ```

   If it prints `open` on Kubernetes, your network plugin does not enforce NetworkPolicy.

4. Open `https://<SITE_NAME>/`, sign in, and run a small made-up table before any real one. For the claims table, use the [settings file](#settings-file-for-the-claims-table).

## Running it

| Task | Docker Compose | Kubernetes |
|---|---|---|
| List accounts | `SERVER python manage.py list` | the same |
| Remove an account | `SERVER python manage.py remove NAME` | the same |
| Server log | `docker compose logs -f server` | `kubectl -n anamika logs -f deploy/server` |
| Status | `docker compose ps` | `kubectl -n anamika get pods` |
| Change a setting | Edit `.env`, then `docker compose up -d` | Edit `settings.env`, then `kubectl apply -k k8s` |
| Renew the certificate | Replace the files in `certs/`, then `docker compose restart ui` | Replace the `anamika-tls` secret, then `kubectl -n anamika rollout restart deploy/ui` |
| Update | Load the new images, then `docker compose up -d` | Push the images under a **new tag**, set `newTag` in `kustomization.yaml`, then `kubectl apply -k k8s` |
| Stop | `docker compose down` | `kubectl -n anamika scale deploy --all --replicas=0` |

- **Restarting the server fails the job that is running.** The user is asked to start it again. Waiting jobs, accounts and finished results are kept. Plan updates for quiet hours.
- The volume holds the accounts, the job list, the server's key and the encrypted results. **These commands delete it:** `docker compose down -v`, `kubectl delete -k k8s`, and deleting the `anamika` namespace.

## Settings

The same names are used in `.env` (Docker Compose) and `k8s/settings.env` (Kubernetes), except where noted.

| Setting | Meaning |
|---|---|
| `SITE_NAME` | The name people type in the browser. The certificate must be for this name |
| `LLM_API` | `openai` for vLLM, SGLang, TGI and LiteLLM; `ollama` for Ollama's own API |
| `LLM_BASE_URL` | Address of the Qwen server. With `openai` it ends in `/v1` |
| `LLM_MODEL` | The name that server uses for the model |
| `LLM_API_KEY` | Only if the server needs one. Kubernetes: the `anamika-model` secret |
| `LLM_CA_BUNDLE` | Only for an internal https certificate. Compose: put the CA file in `certs/` and set `/certs/FILE`. Kubernetes: the `anamika-model-ca` secret |
| `OUTPUT_TTL_HOURS` | Hours an encrypted result stays available for download. Default 72 |
| `SESSION_HOURS` | Hours a sign-in lasts. Default 10 |
| `SERVER_MEMORY` | Memory the anonymisation may use. Default 16 GB. Kubernetes: the memory limit in `server.yaml` |
| `HTTPS_PORT` | Compose only. Default 443 |

No model yet? Give `LLM_BASE_URL` and `LLM_MODEL` any value, for example the ones in the example file.

## Settings file for the claims table

`settings/pmjay-claims.json` holds tested settings for the PMJAY claims table. On the Configure step, choose **Use a settings file** and pick it. Give a copy to each person who runs this table.

| Column | What happens |
|---|---|
| S NO | Removed |
| PMJAY ID, Household ID | Replaced with codes. The same ID gets the same code within one run, and a different one in the next run |
| date of claim | Shortened to the month, then grouped |
| age, State, District, gender, date of claim | Generalised until every combination is shared by at least 10 records |
| claim verification status, procedure package code, clinical specialty, claim amount paid | Released unchanged. The site asks you to confirm this |

- Up to 5% of records may have the grouped columns blanked to reach groups of 10.
- The server reads the district names from the table, so new districts need no change to the file.
- The column names must match exactly. The site refuses the file if they do not.
- Released columns can still say something about a person in rare cases, for example an unusual procedure with an exact amount. Decide whether to keep them before sharing the result.

## What happens to the data

- The browser encrypts the file before sending it. The server decrypts it to anonymise it, so **people with administrator access to the server, the cluster or the volume could read the data during a run**. Limit who has that access.
- The uploaded file and all working copies are deleted when the run ends, whether it succeeds or fails. They are deleted, not overwritten, so keep the volume on an encrypted disk.
- The result is stored encrypted for 72 hours (`OUTPUT_TTL_HOURS`), then deleted. Only the browser that started the run has the key: download the result there before clearing the browser's data.
- The assistant sends Qwen the column names and values from the first 10 rows. People who do not want that can choose "Manual Config", which sends nothing.

## Limits

- One run at a time. Others wait in a queue.
- CSV up to 2.5 GB, JSON up to 1 GB, Excel up to 25 MB. An Excel sheet holds at most 1,048,576 rows, so use CSV for larger tables.
- Free-text columns (remarks, notes) cannot be searched for names in this setup. Suppress those columns.
- The assistant's suggestion is a starting point. **Check every column before running**, above all the ones it lists as released unchanged: it does not propose generalising State, District or gender. Columns it could not classify have to be given a technique or ticked before the run can start.

## When something goes wrong

| What you see | What to do |
|---|---|
| The browser warns about the certificate | It is not for `SITE_NAME`, or the intermediate certificates are missing from `tls.crt` |
| "The server could not be reached" on the run step | Look at the status and the server log ([Running it](#running-it)) |
| The assistant is unavailable | Repeat check 2 in [After installing](#after-installing). Then check the Qwen settings, and that Anamika can reach that port. On Kubernetes, also the last rule in `network-policy.yaml` |
| "The server ran out of memory during this run" | Raise `SERVER_MEMORY` (Compose) or the memory limit in `server.yaml` (Kubernetes) |
| A run fails with another message | The page shows the reason. The server log has the details |

On Kubernetes only:

| What you see | What to do |
|---|---|
| `ImagePullBackOff` | The registry name or tag in `kustomization.yaml`, or a missing registry sign-in |
| `server` stays `Pending` | `kubectl -n anamika describe pod -l part=server`: usually no storage class, or no node with 8 GB free |
| `ui` stays `ContainerCreating` | The `anamika-tls` secret is missing |
| 502 from the ingress | It is not connecting with https, or not sending the host name |
| Uploads fail with 413 | The ingress limits request bodies to less than 100 MB |
