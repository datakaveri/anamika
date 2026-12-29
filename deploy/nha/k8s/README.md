# Deploying Anamika on Kubernetes

Anamika anonymises tables (CSV, Excel, JSON). People use it in the browser. Everything runs in the cluster, and nothing needs the internet once the images are in your registry.

```
users --https--> ui --> server --> assistant --> your Qwen server
                          |
                        volume
```

| Pod | What it does | Port | Stores data |
|---|---|---|---|
| `ui` | Website and https. Passes `/api/` to the server | 8443, published as 443 | No |
| `server` | Receives files, runs the anonymisation, keeps results | 8000, inside only | Yes, on the volume |
| `assistant` | Suggests settings by asking Qwen. Holds no model | 5000, inside only | No |

## What you need

- A cluster with x86_64 nodes, and `kubectl` 1.27 or later. No GPU.
- One node with room for the `server` pod: 1 CPU and 8 GB memory reserved, up to 16 GB used. The other two pods need about 1 GB together.
- A 200 GB `ReadWriteOnce` volume on block storage, on an encrypted disk. **Not NFS**: the job list is a SQLite file, which needs real file locks.
- A network plugin that enforces NetworkPolicy, such as Calico or Cilium
- An internal image registry the nodes can pull from
- A host name for the site and an https certificate for it. Browsers only allow the in-browser encryption on https pages.
- The address, model name and, if used, API key of a Qwen server. This can come later: until then everything works except the assistant's suggestions.
- Rights to create a namespace, or an existing one called `anamika`

## Install

Run these from the unpacked package.

**1. Push the three images to your registry.**

```
tar xzf anamika-nha.tar.gz && cd anamika-nha
sha256sum -c SHA256SUMS
docker load -i images.tar.gz
for i in ui server assistant; do
  docker tag anamika-$i:nha REGISTRY/anamika-$i:nha
  docker push REGISTRY/anamika-$i:nha
done
```

**2. Fill in the settings.** All edits are in the `k8s` folder:

| File | What to set |
|---|---|
| `kustomization.yaml` | Your registry, three times |
| `settings.env` | `SITE_NAME`, and the Qwen address, API type and model |
| `server.yaml` | `storageClassName`, if the default class is not block storage |
| `network-policy.yaml` | In the last rule, the address of the Qwen server. As delivered, the `assistant` pod may connect to any address |

**3. Create the namespace and the secrets.** `tls.crt` must include the intermediate certificates.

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

**4. Choose how users reach it.**

- **LoadBalancer (as delivered):** the `ui` Service gets its own address. Point the host name at it.
- **ingress-nginx:** in `ui.yaml` change the Service type to `ClusterIP`, uncomment `ingress-nginx.yaml` in `kustomization.yaml`, and set the three host names in that file.
- **Another ingress:** it must connect to the `ui` Service with https and send the host name (SNI), accept request bodies of 100 MB, and wait 15 minutes for an answer.

**5. Start it.**

```
kubectl apply -k k8s
kubectl -n anamika get pods          # all three become Ready, usually within a minute
```

**6. Create an account for each person.** You are asked for the password, 12 characters or more.

```
kubectl -n anamika exec -it deploy/server -- python manage.py add NAME
```

## Check that it works

1. Qwen answers: this prints `"available":true`.

   ```
   kubectl -n anamika exec deploy/server -- python -c "import urllib.request as u; print(u.urlopen('http://assistant:5000/suggest-config/health').read().decode())"
   ```

2. The network rules are enforced: this must fail with an error. If it prints `open`, your network plugin ignores NetworkPolicy, and the server pod can reach other systems.

   ```
   kubectl -n anamika exec deploy/server -- python -c "import socket; socket.create_connection(('kubernetes.default', 443), 3); print('open')"
   ```

3. Open `https://<SITE_NAME>/`, sign in, and run a small made-up table before any real one.

## Running it

| Task | Command |
|---|---|
| List or remove accounts | `kubectl -n anamika exec deploy/server -- python manage.py list` (or `remove NAME`) |
| See what the server is doing | `kubectl -n anamika logs -f deploy/server` |
| Change a setting | Edit `settings.env`, then `kubectl apply -k k8s`. The pods restart by themselves |
| Renew the certificate | Replace the `anamika-tls` secret, then `kubectl -n anamika rollout restart deploy/ui` |
| Update | Push the new images under a **new tag**, set `newTag` in `kustomization.yaml`, then `kubectl apply -k k8s` |

- **Keep `server` at one replica.** It runs one job at a time, and two pods could start the same job twice. Do not add an autoscaler.
- **A restart of the `server` pod fails the job that is running.** The user sees "The server restarted during this run. Please start it again." Waiting jobs, accounts and finished results are kept. Plan updates and node drains for quiet hours.
- The volume holds the accounts, the job list, the server's key and the encrypted results. **Deleting the `anamika` namespace, or running `kubectl delete -k k8s`, deletes the volume claim too.**

## What happens to the data

- The browser encrypts the file before sending it. The server decrypts it to anonymise it, so **people with administrator access to the cluster, the node or the volume could read the data during a run**. Limit who has that access.
- The uploaded file and all working copies are deleted when the run ends, whether it succeeds or fails. They are deleted, not overwritten.
- The result is stored encrypted for 72 hours (`OUTPUT_TTL_HOURS`), then deleted. Only the browser that started the run has the key.
- The assistant sends Qwen the column names and the values of the first 10 rows. People who do not want that can choose "Manual Config", which sends nothing.

The settings file for the claims table and the size limits are described in [the main guide](../README.md#settings-file-for-the-claims-table).

## When something goes wrong

| What you see | What to do |
|---|---|
| `ImagePullBackOff` | The registry name or tag in `kustomization.yaml`, or a missing registry sign-in (step 3) |
| `server` stays `Pending` | `kubectl -n anamika describe pod -l part=server`: usually no storage class, or no node with 8 GB free |
| `ui` stays `ContainerCreating` | The `anamika-tls` secret is missing |
| 502 from the ingress | It is not connecting with https, or not sending the host name |
| Uploads fail with 413 | The ingress limits request bodies to less than 100 MB |
| The browser warns about the certificate | It is not for `SITE_NAME`, or the intermediate certificates are missing |
| The assistant is unavailable | Check 1 above. Then the Qwen address in `settings.env` and the last rule in `network-policy.yaml` |
| "The server ran out of memory during this run", or the pod shows `OOMKilled` | Raise the memory limit in `server.yaml` |
