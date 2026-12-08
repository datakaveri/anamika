# Getting started

ANAMIKA removes personal information from a dataset so it can be shared or
analysed safely. Your data is encrypted in your browser and decrypted only
inside **secure environments**. These are locked-down machines whose hardware
proves what software they run, and ANAMIKA checks that proof before it sends
them anything. See [Is my data safe?](05-faq.md#is-my-data-safe) for what this
does and does not protect against.

You can use ANAMIKA in two ways:

- **Anonymise a dataset.** You get back the same records with identifying
  details masked, replaced, generalised or removed, ready to share row by row.
- **Anonymise statistics.** You get back only aggregate figures, such as an
  average, a histogram or clusters, with calibrated noise added so that no
  single person can be picked out from them.

If you are not sure which you need, see [Which option for my data?](02-which-option.md).

## Before you start

- **Sign in.** Click **Login** at the top right. You will be taken to the IUDX
  sign-in page and brought back once you are signed in. **Launch ANAMIKA** stays
  greyed out until you do.
- **Have your data ready**, either as a file or folder on your computer, or as a
  link to Azure Blob Storage. Supported formats and size limits are in
  [Your data in, your results out](04-inputs-and-outputs.md).
- **No data yet?** You can try every step with one of the built-in sample
  datasets. Nothing of yours is uploaded.

## The five steps

The bar at the top of the wizard shows where you are.

### 1. Technique

Choose **Anonymise Raw Datasets** or **Anonymise Dataset Statistics**.

You do not need to say what kind of data you have. ANAMIKA works that out
from the file itself: a spreadsheet, a JSON file, a medical scan (DICOM), a
photo, or a FHIR health record bundle each get the settings that fit them.

### 2. Data Source

Answer **Where is your data?** with one of three cards:

- **I have data in my local machine.** Pick a single file or a whole folder.
  ANAMIKA reads only the start of the file to show you a preview. The file
  itself is encrypted in your browser and uploaded later, after the secure
  environment has been verified.
- **I have data on cloud.** For large data kept in Azure Blob Storage. Upload
  one small sample file so ANAMIKA can read the column names. On the next
  page you give the links to the real data, where the result should go, and
  your Key Vault.
- **Explore the platform with sample data.** Pick a ready-made dataset to see
  how everything works.

### 3. Configure

Decide what happens to each column, or each tag in a scan. For example: keep
it, mask part of it, replace it with a token, group values into ranges, or
remove it. [Privacy techniques explained](03-techniques.md) describes each
option in plain language.

At the bottom of the page, the **Summary** lists anything still missing, such
as a column with no technique chosen or a k-anonymity setting left blank.
**Continue** stays disabled until the list is empty.

### 4. Verify & Run

ANAMIKA checks the secure environment before sending it anything.

- When the check passes you will see **Secure environment verified**. Open
  **View configuration of secure environment** if you want to see the
  evidence: the hardware, secure-boot status and a fingerprint of the
  software.
- Click **I'm OK with the security — anonymise the data** (or **— run the
  application** for statistics). This is your consent to run the job.
- Your data is then encrypted in your browser and uploaded. **Once the upload
  finishes you can close the tab.** The job runs as soon as a secure
  environment is free.

If the check fails, nothing is uploaded. Click **Retry verification**. If it
keeps failing, [report the issue](05-faq.md#reporting-a-problem).

### 5. Output

Preview and download your result. What you get back depends on the kind of
data. See [Your data in, your results out](04-inputs-and-outputs.md#what-you-get-back).

> **Download your result as soon as it is ready** if you uploaded from your
> own computer. The result is encrypted with a key that exists only in the
> browser you started the job from, and the secure environment deletes it when
> it expires. The **Expires in** label on the output page shows how long you
> have left. Another browser or computer cannot open it, and after it expires
> the job has to be run again.

## Finding your jobs later

Open the account menu at the top right and choose **Run History**. It lists your
last 50 jobs with their date, dataset, type and status:

- **View Progress** for a job that is still running
- **View Output** for a finished job
- **View Details** for a job that failed

Jobs appear here even if you closed the tab after uploading.

**Clear History** permanently deletes your finished jobs and their stored
results from the server. Jobs that are still running are kept.
