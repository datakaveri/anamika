# Frequently asked questions

## Privacy and security

### Is my data safe?

- **In transit:** your file is encrypted in your browser before it leaves your
  computer.
- **Before it is sent:** the key that unlocks it is sealed to the platform's
  secure environment, and only after ANAMIKA has checked that environment's
  hardware proof (**attestation**). If the check fails, nothing is uploaded.
- **During processing:** your data is decrypted only inside secure
  environments whose hardware and software have been verified this way.
- **On the way back:** your result is encrypted again, to a key held by your
  browser.

Attestation proves that the machines are running the expected software on
genuine secure hardware with debugging turned off. It does not remove the
need to trust that software.

> **To review:** this answer must match what the platform publishes on the
> Trust page. Today the attestation check covers the hardware only, because the
> reference values for the software are not yet published.

### Who can see my data?

- **Uploaded from your computer:** only the verified secure environments, and
  then your browser when you download the result.
- **Kept in cloud storage:** the secure environment reads the data from your
  storage and writes the result to your output container. Anyone you have
  given access to that storage can see it there.

### What does "Verifying secure environment" check?

That the machine is a genuine confidential virtual machine with:

- secure boot on
- debugging off
- the expected software image

Open **View configuration of secure environment** to see the evidence.

### Is anything about my data included when I report an issue?

No. Reports include the job's status, the step you were on, and your browser
details. Your dataset, its column names and its contents are never included.
Click **Show what will be attached** to see exactly what is sent.

## Running jobs

### The **Continue** button is greyed out

Something required is missing. The Summary box above the button lists what,
for example a column with no technique, an empty **K** or **Suppression
Limit**, or a masked column with no masking rule.

### My job says "Queued". How long will it take?

Jobs run one at a time on each secure environment. When all are busy, your job
waits in line and the page shows how many jobs are ahead of you. When a
secure environment is assigned you will see **A secure environment has been
assigned and is starting your job**. Starting can take a few minutes.

> **To review:** confirm the usual start-up time for an idle secure
> environment and add it here.

### Can I close the tab?

**Yes, once the upload has finished.** The job keeps running, and you can open it
later from **Run History**. If you uploaded from your own computer, come back
**in the same browser**: the key needed to open the result is stored there.

### My upload was interrupted

If you return to the same page within 30 minutes, ANAMIKA offers to resume.
Choose the same file or folder, unchanged, and it continues from where it
stopped. After that, start the upload again.

### "Your session has expired"

Your sign-in has lapsed. Sign in again. Jobs that have already been submitted
are not affected. If the upload is large, ANAMIKA may ask you to sign in again
before it starts, so the upload is not cut off halfway.

### "Secure environment could not be verified"

Nothing has been uploaded. Wait a minute and click **Retry verification**. The
platform may be restarting after maintenance. If it keeps failing, report the
issue.

### "This job failed"

The page shows the reason the secure environment gave, and often a suggested
fix. Common causes:

- **A free-text column could not be processed.**
- **A setting the secure environment does not accept.** The Summary step
  usually catches this before you run.

Click **Report this issue** to send us the details.

## Results

### I can't open my result on another computer

That is by design. Results of uploads from your computer are encrypted to a key
that never leaves the browser you started the job from. Open it there, or run
the job again.

### My result has expired

Results are deleted from the secure environment after a while. The output page
shows how long is left. Once a result has expired, the job has to be run
again.

### A whole column came back as `*`

The **Suppression Limit** was too low for the **K** you chose, so no grouping
could reach k without dropping records, and the column was erased instead.
Raise the suppression limit, lower k, or use wider ranges.

### Masked values came back unchanged

The masked column had no masking rule. Add a position or pattern rule in the
**Masking** section.

### I uploaded JSON or Excel but got a CSV back

Some jobs, currently JSON or Excel with **Free Text Anonymization**, return
CSV. The data is anonymised; only the file format differs. The output page
tells you when this happens.

### Fields are missing from my nested JSON

Fields that had no technique are removed rather than released. That includes
fields that appear only in records the settings page did not sample. Add a
technique for any field you want to keep.

### Why do statistics differ slightly each time?

The noise is random, so each run gives a slightly different answer. That is
what protects individuals. If the numbers are too noisy, raise epsilon. That
trades away some privacy for accuracy.

## Reporting a problem

Click the bug icon at the top right, or choose **Report an issue** from the
account menu:

1. Pick the kind of problem.
2. Describe what you were doing and what went wrong.
3. Click **Send report**.

On a failed job, use **Report this issue** on the job page. The job's details
are then attached for you.
