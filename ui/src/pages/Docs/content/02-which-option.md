# Which option for my data?

ANAMIKA asks you one question up front: **How do you want to protect your
data?** Everything else follows from your answer and from the file you upload.

## Records or statistics?

**Choose _Anonymise Raw Datasets_ if** the people receiving the data need
individual records. For example, a researcher who wants to run their own
analysis, or a department that needs a list it can join to other data.

- You get back the same rows, with identifying details masked, replaced,
  grouped into ranges or removed.
- Works for tables, nested JSON, FHIR health records, medical scans (DICOM)
  and photos.

**Choose _Anonymise Dataset Statistics_ if** the people receiving the data only
need figures, such as an average, a count, a distribution or groups of
similar records.

- You get back only those figures, with calibrated noise added (differential
  privacy).
- Works for tables only, one file at a time.
- Gives the strongest protection: nobody can work out from the result whether
  any particular person was in the data.

**If in doubt, share the least that does the job.** If a few published numbers
answer the question, prefer statistics over records.

## What happens next depends on your data

You do not pick a "mode". ANAMIKA recognises the data and opens the matching
settings page:

| You upload | You will see | You decide |
|---|---|---|
| A table: CSV, Excel, or JSON with one flat record per row | **Anonymization** | A technique per column, and whether to apply k-anonymity |
| JSON whose records contain nested objects or lists | **Anonymization**, with fields shown as paths | A technique per field path |
| A FHIR Bundle, resource or NDJSON | **FHIR Bundle Anonymisation** | A protection level, then any element you want to change |
| A DICOM scan | **DICOM De-identification** | A technique per tag. Burned-in text and private tags are always handled. |
| A photo | **Image De-identification** | What to redact (number plates, people, watermarks) and how |
| A table, with **Statistics** chosen | **Differential Privacy** | The queries to answer and the privacy budget |

Each of these is explained in [Privacy techniques explained](03-techniques.md).

## Common situations

| Situation | Suggested option |
|---|---|
| Publishing a district-level average or count | Statistics: a **Mean** or **Count** query |
| Showing how values are spread, e.g. trip durations or ages | Statistics: a **Histogram** query |
| Finding typical profiles, e.g. property size against rent | Statistics: a **K-Means** query |
| Sharing patient or beneficiary records with a research team | Raw dataset, with k-anonymity on age, PIN code, gender and similar columns |
| Sharing records that must still join to another dataset | Raw dataset, with **Hash** or **Tokenise** on the ID column |
| Complaint or remarks text that may mention names and numbers | Raw dataset, with **Free Text Anonymization** on that column |
| Medical scans for an AI training set | DICOM, starting from the **Research-safe** profile |
| Traffic camera images | Image, with number plates and people redacted |
