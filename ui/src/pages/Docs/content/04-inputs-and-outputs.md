# Your data in, your results out

## Supported formats

| Kind of data | File types | What ANAMIKA does with it |
|---|---|---|
| Tables | `.csv`, `.xlsx`, `.xls`, `.json` (an array of records) | Anonymises it column by column |
| Nested JSON | `.json` whose records contain objects or lists | Anonymises it field by field, addressed by path, e.g. `patient.address.city` |
| FHIR health records | `.json` (Bundle, single resource or array), `.ndjson` | Anonymises it element by element |
| Medical scans | `.dcm` (DICOM) | Removes identifying tags and text burned into the image |
| Photos | `.png`, `.jpg`, `.jpeg`, `.bmp`, `.tif`, `.tiff`, `.webp` | Redacts number plates, people and camera watermarks |

You do not choose the kind of data. ANAMIKA recognises it from the file.

- `.ndjson` is accepted **only for FHIR**, with one FHIR resource per line.
  Convert other NDJSON to a JSON array first.
- **Statistics** (differential privacy) work on tables only, one file at a
  time.

## Size limits

### Uploading from your computer

| Format | Single file | Folder (all files together) |
|---|---|---|
| CSV | 300 MB | 500 MB |
| JSON | 300 MB | 500 MB |
| Excel | 25 MB | 500 MB |
| DICOM | 300 MB | 1 GB |
| Images | 25 MB | 1 GB |

A folder can hold up to 10,000 files. FHIR NDJSON can be converted in the
browser only up to 64 MB, so split larger files.

### Data in cloud storage

For data larger than these limits, keep it in Azure Blob Storage and choose
**I have data on cloud**. You upload one small sample so ANAMIKA can read the
columns. The secure environment then reads the real data directly from your
storage.

## Uploading a folder

Choose **Folder** instead of **Single file** on the Data step. The same
settings are applied to every file, so:

- **All files must be of the same type.** You cannot mix CSV and Excel, or
  DICOM and images.
- **They should look alike.** For tables this means the same columns. For
  Excel it means the same sheets and the same columns in each.
- Pick a **sample file** to configure from. You can switch the preview to
  other files to check they look the same.
- Hidden files and system files (`.DS_Store`, `Thumbs.db`, `__MACOSX`) are
  skipped. Empty or unsupported files are listed under **Not included**.

How a folder is processed depends on what is in it:

- **Tables (CSV, JSON, Excel):** the files are combined and anonymised as
  **one dataset**. The k-anonymity guarantee then holds across the whole folder
  rather than file by file, so one file per person is fine. You get back a single
  combined file with the rows shuffled and no trace of which file each row
  came from.
- **DICOM and images:** each file is de-identified on its own, using the same
  settings.

### Folders in cloud storage

When you give a folder link on the **Data URLs** page:

- It must **end with `/`**, for example
  `https://<account>.blob.core.windows.net/<container>/<folder>/`. Without the
  slash it refers to a single file.
- It must name a folder inside a container, not the container on its own.
- The access (SAS) token must allow both **read** and **list**.

## Excel workbooks with several sheets

All sheets are loaded, and you can browse each one in the preview. If the sheets
describe the same people, for example Patients, Visits and Billing, choose a
**join key**: a column that appears in every sheet, such as a patient ID. The
sheets are linked on that key so the anonymisation accounts for all of them
together.

> **To review:** add "You get back a workbook with the same sheets" once
> confirmed. The UI has sent the sheet-restore settings since 2026-10-07,
> but nobody has yet confirmed on a real job that the workbook comes back with
> the same sheets rather than one merged sheet.

## What you get back

| Kind of data | Result |
|---|---|
| Table | The same format you uploaded, with a preview of the first rows. Changed cells are highlighted green and removed values are greyed out. JSON or Excel with free-text cleaning currently comes back as CSV. |
| Excel | A workbook |
| Nested JSON | A JSON array of your anonymised records, with a record-by-record preview |
| FHIR | The anonymised bundle, with a side-by-side view of before and after |
| DICOM | The de-identified `.dcm`, with before and after views of the image and tags |
| Photo | The redacted image, with the number of regions redacted |
| Folder of scans or photos | An archive with one result per file |
| Statistics | The figures themselves, shown on the page (see below) |

For tables, the output page also shows:

- **k**: the minimum group size the data was anonymised to
- **Rows released** and **Rows suppressed**: how many rows were kept, and
  how many were removed because they could not be hidden in a large enough
  group

### Statistics results

Results for statistics are shown on the page, not downloaded. You see the
noisy value for each query and the privacy budget (epsilon) it used:

- **Mean** and **Count:** the private value
- **Histogram:** the private count in each bin
- **K-Means:** cluster profiles with approximate record counts, and
  convergence charts

> **To review:** the page also shows the true, non-private values next to the
> noisy ones. That needs settling before this section is published.

### If you uploaded from your computer

- The result is **decrypted in your browser**, and its integrity is checked
  against the secure environment's checksum when you download it.
- It can only be opened **in the browser you started the job from**.
- It is available only for a limited time. The **Expires in** label shows how
  long. Download it before then, or you will have to run the job again.
- You can come back to it later from **Run History** in the same browser,
  until it expires.

### If your data is in cloud storage

The full result is written to the **output container** you gave on the Data
URLs page. The output page shows a preview of a few rows and, for tables, a
**Proof of K Anonymisation** chart. The chart shows that every group of
similar records in the output has at least *k* members.
