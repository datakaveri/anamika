# Privacy techniques explained

## Tables

### How sensitive is each column?

On the settings page, columns are grouped by how much they could reveal about
a person:

| Group | Meaning | Usual treatment |
|---|---|---|
| **Highly sensitive** | Identifies a person directly, or must never be shared (Aadhaar number, name in remarks) | Remove the column, or clean the free text |
| **Moderately sensitive** | An identifier the recipient may still need to link records (patient ID, phone number) | Hash, encrypt, mask or tokenise |
| **Indirectly sensitive** (quasi-identifiers) | Harmless alone, identifying together (age, PIN code, gender) | Group into ranges with k-anonymity |
| **Insensitive** | Reveals nothing about a person | Released unchanged |

> Columns you do not assign a technique to are **released exactly as they
> arrived**. The page lists them so you can check.

### Getting a starting point

- **Configure it Manually.** Pick each technique yourself and assign columns
  to it. Nothing is chosen for you.
- **Use Privacy Assistant** (where available). The assistant reads your column
  names and a few sample rows. It then proposes a technique for each column
  and explains why. You can ask it questions and change any suggestion
  before applying. It sees only the first few rows, so check columns whose
  values only vary further down the file.

As you work, a **Preview** strip shows a sample of what a value will look like.
It is an illustration only; the real values are produced in the secure
environment.

### Techniques for identifying columns

| Technique | What it does | Example |
|---|---|---|
| **Suppress** | Removes the column entirely | — |
| **Hash** | Replaces each value with a fixed-length code. The same value gives the same code within one job. | `9876543210` → `a3f9…` |
| **Encrypt** | Scrambles the value with a key. **Format preserving** keeps its shape, e.g. a 10-digit number stays a 10-digit number. | `9876543210` → `4410729856` |
| **Mask** | Hides chosen characters | `9876543210` → `98******10` |
| **Tokenise** | Replaces each value with a token | `9876543210` → `TK-48213907` |
| **Charcloak** | Obscures the value character by character | — |
| **Free Text Anonymization** | Finds names, addresses, phone numbers and IDs inside sentences and replaces them, leaving the rest of the text intact | "Ramesh Kumar of Hisar called" → "[PERSON] of [LOCATION] called" |

For tables, **Suppress**, **Hash**, **Mask** and **Free Text Anonymization**
cannot be undone. **Encrypt** can be undone only with the key.

> **To review:**
> - The Charcloak row is blank: what it does and whether it can be undone
>   both need confirming.
> - Tokenise: say whether tokens are consistent across rows and whether they
>   can be reversed on the standard path. Only saved vaults on the
>   confidential-compute path are reversible, and that path is off in
>   current builds.
> - The Free Text Anonymization example output is my guess at the format.
>   Check it against a real run.

**Masking** needs a rule for each column. There are two kinds:

- **By position:** click the characters to hide. Use this when every value has
  the same length.
- **By pattern:** for example, everything before `@`, or everything after the
  last `-`.

A masked column with no rule is released **unchanged**, so the Summary warns
you until every masked column has one.

> **To review:** Free Text Anonymization should stop the job rather than
> release text it could not check. The UI asks for this (`on_failure: "fail"`), but the separate
> NER machine was rolled out in warn mode and falls back to local cleaning. This
> needs confirming on a real job where cleaning fails.

A column can have only one technique. If you assign it twice, the page warns
you.

### k-anonymity: hiding people in a crowd

Removing names is often not enough. A 47-year-old woman in PIN code 125001 may
be the only person in the data with that combination. **k-anonymity** fixes
this by making every combination of quasi-identifiers shared by at least
**k** records. It does this in two ways:

- **Grouping values into ranges**, for example age 47 → 40–49, or PIN code
  125001 → 1250**.
- **Dropping the few records** that still cannot be hidden.

You set:

- **Quasi-identifiers:** the columns to group. For numbers, choose a **Size**
  (the range width, e.g. 10 for decades) or define **Fixed Bins** yourself.
- **K:** the minimum group size. Higher k means more privacy and less detail.
  Values of 5–10 are common. Use more for sensitive data.
- **Suppression Limit:** the share of records, between 0 and 1, that may be
  dropped to reach k. For example, 0.01 allows 1%.

> **A suppression limit of 0 does not mean "keep every record".** It means
> "only accept a grouping that leaves nobody below k". If no such grouping
> exists, the whole column is erased and comes back as `*`. If a column comes
> back as all `*`, raise the limit slightly.

**Not sure what k to use?** Choose **Suggest parameters for me**. A first pass
tries several combinations of k (5, 10, 50, 100) and suppression limit (0%,
1%, 10%) and shows them as a grid:

- each cell shows how many records would be dropped
- a darker cell means more detail is kept

Pick a cell to run the real anonymisation with those values.

## Statistics (differential privacy)

Differential privacy adds carefully sized random noise to each answer. The
noise is large enough that the answer would be almost the same whether or not
any one person were in the data, and small enough that it stays useful.

### Privacy level

- **Item level** protects each record. This is the default.
- **User level** protects each person, even if they appear in several records.
  You choose the column that identifies the person.

### Epsilon: the privacy budget

**Epsilon** controls the trade-off between privacy and accuracy:

- **Lower** epsilon means more noise and more privacy.
- **Higher** epsilon means less noise and less privacy.

As a guide, 0.1 gives strong privacy, 0.5 is balanced, and 1 favours
accuracy. Every query spends part of the budget. The output page shows the
**Cumulative Epsilon Budget** used across all queries in the job.

### Queries

| Query | Returns | You set |
|---|---|---|
| **Mean** | The average of a column | Column, min and max value, epsilon |
| **Count** | How many records meet a condition, e.g. `age >= 60` | Column, condition, epsilon |
| **Histogram** | The count in each range | Column, bin width or number of bins, epsilon |
| **K-Means** | K typical profiles across two numeric columns, each with an approximate count | Two columns, their expected ranges, K, epsilon, approximate dataset size |

Two settings are easy to get wrong:

- **Min, max and valid range.** Enter the range you would expect for this
  kind of data in general, not the smallest and largest values in your file.
  Using the file's own extremes leaks information. Values outside the range
  are clipped to its edge.
- **Approximate dataset size** (k-means). Use a rounded or already-published
  figure, such as 100000, not the exact row count, because this number is
  released with the result.

## Medical scans (DICOM)

Start from a profile, then adjust any tag:

- **Basic** removes every identifying tag. It is the safest option and the
  least useful for later analysis.
- **Research-safe** keeps the data analysable:
  - patient and accession IDs are hashed, so scans from the same patient in the
    same job can still be linked (a separate job hashes them differently)
  - birth dates are cut to the year (`19780412` → `1978****`)
  - everything else identifying is removed

The techniques are **Remove, Hash, Encrypt, Mask, Tokenise** and **Charcloak**.
For scans:

- **Remove** blanks the value but keeps the tag, so DICOM viewers can still
  open the file.
- **Hash** links values within one job, but not across separate jobs.

These are always applied, whatever you choose:

- Text burned into the image (names, IDs, dates on the scan itself) is blacked
  out, and the result is checked to confirm none survived.
- Private (vendor-specific) tags are deleted.

> **Tags you do not assign are kept unchanged.** The page warns you about
> identifying tags that have no technique.

> **To review:** the DICOM app replaces only 9 kinds of UID. UIDs nested inside
> sequences (e.g. ReferencedSOPInstanceUID) pass through and can link the
> output back to the original study. Overlays (60xx) can't be configured. Fix
> this in the app, or state it here, before publishing.

## Photos

- **What to redact:** number plates, people and camera watermarks. All three
  are on by default.
- **How:**
  - Number plates can be blacked out, blurred or pixelated.
  - People can be blurred, blacked out or greyed out.
  - Watermarks are always painted over.
- **Metadata:**
  - **Strip all** (the default) removes everything hidden in the file.
  - **Preserve geo** keeps the location, but it also keeps the camera serial
    number, timestamps and owner details.
- **Size:**
  - **Preserve** (the default) keeps the original dimensions.
  - **Normalise** rescales to a standard size and does not keep the aspect
    ratio.

## FHIR health records

Choose a level, then change any block or field:

| Level | Protection |
|---|---|
| **1** | Least protection, most detail. Identifiers hashed, places and dates mostly kept. |
| **2** (default) | Balanced. Fewer identifiers, dates to the month, free text removed. |
| **3** | Most protection. Identifiers removed, dates to the year, coded clinical data kept. |

Resource IDs and references between resources are always replaced with
pseudonyms, so the bundle stays internally consistent. Free-text notes are
removed unless you turn on **Release free-text fields after NER cleaning**.

## Nested JSON

Fields are shown as paths, such as `patient.address.city`, so the same key can
be treated differently in different places. k-anonymity is not available for
nested data. **Use Suppression for identifying fields.** Hashing and Tokenization are not
yet recommended for nested JSON.

> **A field you do not configure is removed, not released.** This covers
> fields that appear only in records the page did not sample.

> **To review:** nested JSON jobs currently write their hash salt and token
> vault into the output container, so anyone given the result can reverse every
> hash and token. That is why the published text above steers people to
> Suppression without saying why. Once the leak is fixed, drop that sentence.
