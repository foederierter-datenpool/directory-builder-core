# directory-builder-core

Use-case-agnostic engine for config-driven federation pipelines: fetch
heterogeneous sources, lift them to RDF, extract typed entities, map them onto a
unified target schema, then match, merge and resolve them into one federated
directory.

An **instance** is a repo holding only declarative config and per-source
artefacts, with no engine code:

```
config/
  federation.ttl        # the decisions: sources + facts, target schemas,
                        # field mappings, match/merge/resolve rules
  curation.ttl          # optional: curated owl:sameAs pairs, value corrections
  publication.ttl       # optional: DCAT-AP.de catalog metadata; present turns
                        # the publish step on (→ data/catalog.ttl).
                        # `init publication` drafts one from federation.ttl
sources/<name>/
  fetch.js              # how to fetch this source
  extract.sparql        # how to extract entities from its lifted RDF
  extract.js            # optional: postprocess extracted quads
  static/               # the data itself, for static-file sources
registry/
  identity.ttl          # engine-maintained: minted entity IRIs and their
                        # source members. Accumulated state: commit it
  history.ttl           # engine-maintained: append-only log of identity
                        # events (mint, member joined)
webapp/
  content/about.md      # optional: the webapp's About page prose
  exporters/<name>.js   # optional: output adapters the webapp loads at runtime
```

The `webapp/` half is optional. A pipeline-only instance is
`config/` + `sources/` and produces `data/` for downstream use.

Everything else follows by convention from the source names. The discovery
rule: a named open set (sources, exporters) is declared in federation.ttl and
its files follow by convention; a single well-known slot (the About page)
works by file presence alone. See [`example/`](example/) for a runnable
instance and the full data flow.

**Status.** Published on npm as
[`@directory-builder/core`](https://www.npmjs.com/package/@directory-builder/core),
MIT licensed. Built in 2026 at the [Civic Data Lab](https://civic-data.de) in the
project [Föderierter Datenpool](https://civic-data.de/foederierter-datenpool/).
Instances built on it:

| Instance | What it federates |
| --- | --- |
| [sosuse-directory-builder](https://github.com/foederierter-datenpool/sosuse-directory-builder) | Social support services in Germany from five sources. The reference instance, with a published webapp and APIs |
| [funding-directory-builder](https://github.com/foederierter-datenpool/funding-directory-builder) | Funding programmes |
| [maennerberatung-directory-builder](https://github.com/foederierter-datenpool/maennerberatung-directory-builder) | Counselling services for men. Frozen on core 0.2.1, so its config predates this README |

**Where to start.** To try it, follow [Installation](#installation) and
[Start a new instance](#start-a-new-instance). To build your own directory,
continue with [Add a source](#add-a-source) and
[Make manual corrections](#make-manual-corrections). The
[configuration reference](#configuration-reference) lists the terms
`federation.ttl` understands, and [Limitations](#limitations) says what the
engine does not do.

## Prerequisites

- Node.js (the published instances run on Node.js 24)
- Java (the published instances run on Java 21; needed for [SPARQL Anything](https://github.com/SPARQL-Anything/sparql.anything),
  auto-downloaded on first run)

## Installation

1. Create a new directory, e.g. `my-federation`
2. Inside it, run `npm install @directory-builder/core`
3. To start from a runnable example, run `npx directory-builder init`. It copies
   the example's `config/` and `sources/` (from this repo's [`example/`](example/))
   into the current directory. Skip it to start empty.

### Configuring the pipeline

Edit `config/federation.ttl`, which holds the federation's decisions (sources, target
schemas, field mappings, match/merge/resolve rules, and an opt-in `:EnrichRule`
to geocode entities or inherit values across an entity relationship). It's the
one required file; see [`example/config/federation.ttl`](example/config/federation.ttl) for
a worked example and [`src/validate/federation.shacl.ttl`](src/validate/federation.shacl.ttl)
for the full contract it must satisfy. Then, per source:

- create `sources/<name>/fetch.js` (optional: static sources default to copying `static/`)
- create `sources/<name>/extract.sparql` (optional when one source field is flagged `:iriSource true`)
- for static-file sources, put the data in `sources/<name>/static/`

Add `:federation :baseUrl "https://example.org/directory/"` for a directory that
gets deployed: it is the single statement of where the webapp lives, feeding both
the webapp build's base and the IRIs the publish step below writes.

Optionally add curated `owl:sameAs` / `owl:differentFrom` pairs and
`:ValueCorrection` entries (known-wrong literals, rewritten at resolve) in
`config/curation.ttl`.

Set `:dedupWithinSource false` on sources whose IDs distinguish separate records.
This skips direct same-source pairs and prevents indirect same-source matches in
fuzzy clusters. Curated `owl:sameAs` pairs allow exceptions. Required exact-key
rules can propagate curated equivalences, including to same-source records;
`owl:differentFrom` always keeps records apart across the whole cluster.

To publish the directory as an open dataset, add `config/publication.ttl`. Start
from a draft derived from your federation:

```sh
npx directory-builder init publication
```

It writes the catalog node, its homepage from `:baseUrl`, and one `dcat:Dataset`
per target schema (titled from each schema's `rdfs:label`), leaving a `TODO:`
placeholder wherever only you can decide (publisher, contact, licence, prose).
The draft is valid as it stands, so the publish step works immediately and the
placeholders show up in the published catalog until you replace them; the licence
placeholder is `other-closed`, which grants nothing, so an unedited draft cannot
publish data under an open licence nobody chose. From there it is a hand-edited
config file like the others: nothing regenerates it, and `init publication`
refuses to overwrite it.

The file holds [DCAT-AP.de 3.0](https://www.dcat-ap.de/def/dcatde/3.0/spec/)
catalog metadata (publisher, licence, themes); see
[`example/config/publication.ttl`](example/config/publication.ttl) for a filled-in
one. The catalog and the other nodes it describes are published under
`:federation :baseUrl`.

Check the setup before running: `npx directory-builder validate`.

## How-to guides

### Start a new instance

```sh
mkdir my-federation && cd my-federation
npm install @directory-builder/core
npx directory-builder init       # copies the example's config/ and sources/
npx directory-builder            # runs the pipeline, writes data/
npx directory-builder webapp     # serves the result in the browser
```

This runs the bundled example: three small library directories merged into
one. To turn it into your own directory, work in this order and rerun after
each step:

1. In `config/federation.ttl`, replace the target schemas and fields with what
   your directory should contain. Reuse existing vocabulary terms such as
   `schema:name` where they fit.
2. Replace the example sources with your own, one at a time, see
   [Add a source](#add-a-source).
3. Adjust the match rules until the Match page shows the duplicates you expect
   and no wrong ones.
4. Curate what the rules cannot decide, see
   [Make manual corrections](#make-manual-corrections).

### Add a source

A source has a short lowercase name, here `cityopen`. By convention the name
is used for the folder `sources/cityopen/`, the node `:cityopenSource` in
`federation.ttl`, and the record IRIs `:cityopen-<id>`.

1. **Get the data in.**
   - *Files you were given:* put them in `sources/cityopen/static/`. Nothing
     else is needed; the default fetch copies them.
   - *An API or website:* write `sources/cityopen/fetch.js`. It is called as
     `node fetch.js <outDir> <fetchUrl> <runParamsJson>` and writes the raw
     files into `<outDir>`. `@directory-builder/core/fetch` has helpers for
     retries, paging and completeness checks (see [Large datasets](#large-datasets)).
     Make the fetcher fail when the response is incomplete, so that a short
     harvest does not pass as a complete one.

2. **Declare the source** in `config/federation.ttl` and list it under
   `:federation :hasSource`. `:format` selects the bundled lift to RDF
   (`ft:JSON`, `ft:CSV`, `ft:XML`, `ft:HTML`, `ft:XLSX`); `:fieldPath` is the
   key as it appears in the data.

   ```turtle
   :cityopenSource a :Source ;
       rdfs:label    "CityOpen Data" ;
       skos:notation "co" ;            # short code, used in webapp links
       :retrieval    "Files" ;         # shown on the Sources page; "API" for fetched sources
       :format       ft:JSON ;
       :hasField     :co-id, :co-name, :co-postalCode .

   :co-id         a :SourceField ; :fieldPath "id" .
   :co-name       a :SourceField ; :fieldPath "name" .
   :co-postalCode a :SourceField ; :fieldPath "postalCode" .
   ```

   A fetched source also gets `:fetchUrl "https://..."`.

3. **Look at what arrived.** Run `npx directory-builder ingest` and open
   `data/ingest/lifted/cityopen/`. Every key of the source is now a predicate
   `xyz:<key>`. These are the names the next two steps work with.

4. **Extract the records.** `sources/cityopen/extract.sparql` is a `CONSTRUCT`
   query that gives every record an IRI and tags it with its source:

   ```sparql
   PREFIX xyz: <http://sparql.xyz/facade-x/data/>
   PREFIX cdp: <https://civic-data.de/pipeline#>

   CONSTRUCT {
       ?org cdp:fromSource cdp:cityopenSource ;
            ?p ?o .
   } WHERE {
       ?node xyz:id ?id ;
             ?p ?o .
       FILTER(isLiteral(?o))
       BIND(IRI(CONCAT(STR(cdp:), "cityopen-", STR(?id))) AS ?org)
   }
   ```

   For a flat source like this one you can skip the file: flag the id field
   with `:iriSource true` and the engine derives the same query. When one row
   holds several things (a service and the office offering it), declare them
   with `:hasEntity` and let the query emit one IRI per entity with a
   `cdp:targetSchema`; the example's `readcity` source shows how. Cleaning
   values (splitting, normalising) also belongs here, or in an optional
   `extract.js`. The map step only renames.

5. **Map the fields** onto the target schema:

   ```turtle
   :cityopen-mapping a :Mapping ;
       :fromSource :cityopenSource ;
       :toTarget   :organisationSchema ;
       :hasFieldMapping
           [ :from :co-id         ; :to :t-identifier ] ,
           [ :from :co-name       ; :to :t-name       ] ,
           [ :from :co-postalCode ; :to :t-postalCode ] .
   ```

   Source fields you do not map are left out of the directory.

6. **Check and run.** `npx directory-builder validate` checks the config
   against the files. `npx directory-builder federate` then reuses the ingest
   from step 3 and runs extract to resolve.

7. **Inspect the result** with `npx directory-builder webapp`: Sources shows
   the fields that arrived, Map the mapping, Match the records the new source
   shares with the others, and Merge where their values differ. If the source's
   own ids already tell its records apart, set `:dedupWithinSource false` so
   the matcher only compares it against other sources.

When the source later renames or drops a field you map, federation stops with
`extracted output drifted from config` and names the field. Update the
declaration, extract and mapping to the new shape.

### Make manual corrections

Rules cannot decide every case. `config/curation.ttl` records the decisions a
person made, so they are applied on every later run:

```turtle
@prefix :       <https://civic-data.de/pipeline#> .
@prefix owl:    <http://www.w3.org/2002/07/owl#> .
@prefix schema: <http://schema.org/> .

# Always merge these two records.
:cityopen-co-3 owl:sameAs :civichub-ch-102 .

# Never merge these two records.
:cityopen-co-2 owl:differentFrom :civichub-ch-101 .

# Rewrite a value in the directory.
[] a :ValueCorrection ;
    :entity :civichub-ch-100 ;
    :on     schema:name ;
    :wrong  "Central City Library (Main Branch)" ;
    :right  "Central City Library" .
```

The records are from the bundled example, so you can paste the file into
`config/curation.ttl` there and see each effect:

| Entry | Without it | With it |
| --- | --- | --- |
| `owl:sameAs` | "Old Town Reading Room" and "Northside Community Library" are two entities | They are one entity. In the example they are in fact different libraries; the pair only shows the mechanism |
| `owl:differentFrom` | "Riverside Branch Library" and "Riverside Library" are merged | They are two entities |
| `:ValueCorrection` | The directory shows "Central City Library (Main Branch)" | The directory shows "Central City Library" |

- Refer to *source records* (`:<source>-<id>`). The Match page shows the
  record IRIs of every cluster; they are also in
  `data/pipeline/extracted/<source>.ttl`. `:ValueCorrection :entity` also
  accepts the IRI of a merged entity, but that IRI can change between runs
  unless harvesting mode keeps it stable.
- **`owl:sameAs`** merges two records whatever their score, also within one
  source that has `:dedupWithinSource false`.
- **`owl:differentFrom`** keeps two records apart across the whole cluster,
  even when a third record resembles both.
- **`:ValueCorrection`** is applied at resolve, to the merged entity the
  record belongs to: every value there that equals `:wrong` is rewritten.
  `merged.ttl` and the Merge page keep showing what the source said; only
  `directory.ttl` carries the fix. Leave out `:entity` to rewrite the value
  wherever it occurs.
- Apply the file with `npx directory-builder federate`; no new ingest is needed.
- Add a comment with the two names and the reason, so the next person can
  check the decision.

A correction here only changes your directory. The source still carries the
error, so report it to its maintainers too, and remove the entry once they
have fixed it.

## Run a pipeline

Two ways, both running the same engines, rooted at the instance directory.

Via command (root = where you invoke):

```sh
npx directory-builder            # full pipeline: ingest + federate
npx directory-builder ingest     # fetch + lift only
npx directory-builder federate   # extract → map → match → merge → resolve (→ enrich) → validate (→ publish)
```

Or programmatically:

```js
import { Pipeline } from "@directory-builder/core"

const pipeline = new Pipeline()   // root defaults to process.cwd()
await pipeline.run()              // ingest + federate
```

`new Pipeline({ root })` points the engines at an instance directory other
than the cwd, e.g. for driving several instances from one process or a test
fixture.

Each source's `fetch.js` is invoked as `node fetch.js <outDir> <fetchUrl-or-staticDir>
<runParamsJson>`. The JSON holds all `:hasRunParam` values grouped by name;
each fetcher picks the parameters it needs. For static-file sources `fetch.js`
is optional: without one, the default fetch copies `sources/<name>/static/`
verbatim. `extract.sparql` is likewise optional when the source flags one of its
fields `:iriSource true`: the engine derives a default extract from that field
(skolemise on it, URI-escaped so any value mints a valid IRI, and copy the scalar
fields) and puts the resolved query on record under
`data/pipeline/default-extract-queries/`. `:iriSource` names the mint key
directly, independent of whether that field is also mapped to
`schema:identifier` in the output.

An optional `sources/<name>/extract.js` exports a synchronous default function
`(quads, dataFactory)` returning an iterable of quads. It runs after SPARQL
extraction and deduplication, before the extracted Turtle is written. Use it for
source-specific parsing such as HTML-to-text conversion.

A source declared with `:enabled false` stays in the config but is skipped by
the engines and hidden from the webapp's Sources page, e.g. while its files
aren't available yet.

Engines journal their executed steps as p-plan RDF (`data/ingest/ingest-log.ttl`,
`data/pipeline/federate-log.ttl`). The journals record the steps that ran.

After resolve and optional enrichment, the pipeline generates
`data/target-vocabulary.ttl` from `config/federation.ttl`. This application profile
combines RDFS term descriptions and SHACL shapes in one deterministic file.
Optional `sh:*` annotations on target schemas and fields are
preserved, including nested rules such as `sh:or`. Missing annotations add no
constraints: datatype, required fields and cardinality are not inferred.

The validate step uses this file directly to check `data/directory.ttl` before
publication. It saves `data/pipeline/validation-report.ttl`; nonconforming output
prints the full report and fails the run. The `validate` CLI command remains a
preflight check of the instance configuration. The webapp's Vocabulary page
shows and downloads the complete profile, with a config-derived fallback for
snapshots that do not contain it.

To build the vocabulary alone, run `npx directory-builder vocabulary`
from an instance directory. This reads only `config/federation.ttl`; it needs no
source files or existing pipeline output. In this core repository,
`npm run vocabulary:build` builds it for the bundled example.

RDFS descriptions authored on class or property IRIs in `federation.ttl` describe
the terms themselves. Labels and comments on target schemas and fields describe
their local use and stay on the generated shapes. Generation does not fetch
upstream vocabularies or infer global RDFS domains and ranges from local rules.

The federation pipeline also writes `data/pipeline/preparation/<source>.ttl`:
per-source Turtle files containing recorded before/after cleanup values and
normalised match keys. These complement `data/provenance.ttl`, which traces the
federated values' origins. The Entities info modal links to
`data/pipeline/preparation/` on the published site and, for GitHub repositories,
on the `gh-pages` branch. Their contents load only when a file is opened.

Minting is write-once: the match step keeps an identity registry
(`registry/identity.ttl`, created on the first run) assigning each source
record to its minted entity IRI. A cluster with a known member reuses the
registered IRI. If it splits, one fragment retains that IRI and others mint new
ones. Splits are reported in the console; they have no history event yet.
Alongside it, `registry/history.ttl` is an
append-only log of identity events (mint, member joined) grouped under a
timestamped `:Revision` node per changing run. It is the registry's provenance:
where the snapshot in `identity.ttl` came from. Both are written only when
something changes, so a harvest without identity changes leaves them and their git diff
untouched, and the revision counter only advances when an identity changes.
Unlike `data/`, the registry is accumulated state that a run cannot regenerate.
Commit it, and review its diff after each harvest.

An address with one valid source-provided latitude/longitude pair keeps that
pair without a geocoder lookup. When matched addresses have different pairs,
resolve selects one complete source pair. If a source address carries conflicting
coordinate values that cannot be paired, resolve leaves it for geocoding rather
than combining unrelated values. Other addresses use the geocoding cache in
`registry/geocache.json`, independent of identity registry persistence and
`:harvestingModeActive`. Entries are keyed by a SHA-256
hash of the address query's street, postcode, city and country. Keys normalise
case, Unicode composition and whitespace; the original query, coordinates and
any adjusted street remain stored. Entities sharing a query reuse one result,
even if their IRIs change. Cached misses are retried when their geocoder or
dataset changes. A changed address uses a different entry.

Entity-keyed caches are converted automatically during enrichment using their
saved queries. Duplicate entries collapse; conflicting results are discarded
and looked up again when that address is used. Keep the cache between runs.
Uncached addresses without coordinates still trigger individual Nominatim
requests; this cache does not enable batch geocoding. Follow the public service's
[usage policy](https://operations.osmfoundation.org/policies/nominatim/), which
discourages large bulk jobs and limits recurring jobs to four requests per minute.

Geocoding checks the address cache, then a local Nominatim service, with public
fallback. See the [optional local setup and runtime settings](tools/nominatim/README.md)
for large address collections, dataset provenance and strict cache-only runs.
Set `GEOCODE_REQUIRE_LOCAL=true` for runs that must stop if the configured
service is unavailable; this also rejects an explicitly configured public endpoint.

## Run the webapp

The webapp ships with the package; it fetches an instance's `config/` +
`data/` at runtime, so one app serves every use case and instances hold no
webapp code. Only the small federation config, catalog and About content load
at startup; each page fetches its own artifacts when opened. The pipeline writes
`data/pipeline/entity-sources.json` so Directory can filter by source without
downloading per-triple provenance. Directory and Merge page by 100. Directory
groups entities in `:hasTargetSchema` order, then by entity IRI within each type.
Match keeps its full graph for up to 500 clusters and pages larger graphs in
related groups. Maps show all geocoded addresses, with an optional postal code
prefix filter. Markers use a shared canvas and build tooltips when opened.

For large instances, add `:federation :webappChunking true .` to
`config/federation.ttl` and rerun federation. After validation, the pipeline
adds compact indexes and detail chunks for Directory, Match and Merge under
`data/webapp/`. Each view loads only the details it displays and reuses visited
chunks. Match keeps the complete relationship index for connected-group paging.
Existing pipeline artifacts remain complete and unchanged for downloads and APIs.
Omit the setting or use `false` to load the full RDF files; the next federation
run removes the generated chunks. Snapshots without a compatible index also
use the full RDF files.

Query opens without loading the directory. Its first query or visual-builder
use loads the complete graph into a worker, which parses and queries it without
blocking the page. Subsequent queries reuse that store. Set
`:federation :queryEndpoint "https://example.org/directory/sparql"` to query a
server instead, including its named graphs. The endpoint must allow browser
requests through CORS; its snapshot can differ from the site's downloads.

Query examples in `webapp/content/query-examples.ttl` use `cdp:query` for inline
SPARQL or `cdp:queryFile` for a site-relative file. Links of the form
`#/query?example=<URL-encoded example IRI>` open that example in the editor.

From an instance directory:

```sh
npx directory-builder webapp                         # dev server
npx directory-builder webapp build                    # production build → webapp/dist/
npx directory-builder webapp build --base /repo/     # ... with an explicit vite base
```

The build's base comes from `:federation :baseUrl`'s path when that is declared,
so a deployment states its URL once and the built site's asset paths cannot
drift from the IRIs the published catalog points at. `--base` overrides it (and
warns when the two disagree).

`webapp build` stages the instance's `config/`, `data/` and
`webapp/{content,exporters}/` into `webapp/dist/` next to the bundle, so
`webapp/dist/` is the complete site, ready to publish as-is.

Vite generates a minimal HTML index in `data/` and each of its subdirectories,
with relative links to files, child directories and the parent. These indexes
also work in development, skip hidden files and preserve any existing
`index.html`. Pipeline → Pipeline files links to `data/` on the site and, for
GitHub repositories, on the `gh-pages` branch. Browsing an index loads no data
files until a link is opened.

The two are independent: the dev server never needs a prior build, and `webapp
build` exists only to produce the deployable. Both show whatever `data/` the
pipeline last produced, so run the pipeline first (and rebuild before
publishing, or `dist/` keeps the stale snapshot).

For webapp development in this repo:

```sh
npm run webapp                                       # dev server on example/
INSTANCE=../sosuse-directory-builder npm run webapp  # any other instance dir
```

Instances own the About page by providing `webapp/content/about.md` (markdown,
served and deployed like config and data); without one, a generic default
renders. The Query page's starting query works the same way, via
`webapp/content/query.sparql`. On the `:federation` node, `rdfs:label` sets
the page title and `:repository "https://github.com/…"` adds the GitHub links
(nav, static-source folders); both stay generic/hidden when absent.

The APIs page shows a short default guide to `directory-api`. Provide
`webapp/content/apis.md` to replace it with your instance's endpoints and examples.
The file is optional and is served/published with the other webapp content.

Instances can inject **exporters**: output adapters mapping the directory
into an external schema. The federation declares them (`:federation
:hasExporter "x"`), the module lives at `webapp/exporters/x.js` in the instance
(served and deployed like config and data), and the Download page loads it at
runtime: it exports `label` / `filename` / `mime` and
`build(finalTtl, toolkit)`, where the toolkit passes in helpers like
`sparqlSelect`, since a runtime-loaded module cannot resolve bare imports.

Browser-safe helpers (TTL parsing, path conventions, journal vocabulary) are
exported separately so bundlers never see the engines' Node imports:

```js
import { CDP, parseTtl, PATHS } from "@directory-builder/core/utils"
```

## Configuration reference

The terms `config/federation.ttl` understands, in the namespace
`https://civic-data.de/pipeline#`. The authoritative contract is
[`src/validate/federation.shacl.ttl`](src/validate/federation.shacl.ttl);
[`example/config/federation.ttl`](example/config/federation.ttl) shows most of
them in use.

**On `:federation`**

| Term | Meaning |
| --- | --- |
| `:hasSource`, `:hasTargetSchema` | The sources and target schemas that take part |
| `:baseUrl` | Where the webapp is deployed, with trailing slash. Sets the build's base path and the catalog's IRIs |
| `:harvestingModeActive` | `true` (default) keeps entity IRIs stable across runs through `registry/identity.ttl`. `false` skips the registry, so IRIs can change from run to run |
| `:webappChunking` | `true` writes paged data for the webapp, for large instances |
| `:queryEndpoint` | SPARQL endpoint the Query page uses in place of loading the files into the browser |
| `:hasExporter` | Name of an exporter module under `webapp/exporters/` |
| `:repository`, `rdfs:label` | GitHub links and page title in the webapp |
| `:maxConcurrentSources`, `:maxConcurrentLifts`, `:maxMatchWorkers` | Parallelism limits, see [Large datasets](#large-datasets) |

**On a `:Source`**

| Term | Meaning |
| --- | --- |
| `:format` | File type of the raw data: `ft:JSON`, `ft:CSV`, `ft:XML`, `ft:HTML` or `ft:XLSX` |
| `:fetchUrl` | Passed to `fetch.js`. Leave it out for a source read from `static/` |
| `:hasField` / `:hasEntity` | The source's fields, directly or grouped into several entities per row |
| `:iriSource` (on a field) | Use this field as the record id when there is no `extract.sparql` |
| `:dedupWithinSource` | `true` (default) also searches for duplicates within the source. `false` trusts its ids |
| `:enabled` | `false` keeps the declaration but skips the source |
| `rdfs:label`, `skos:notation`, `:retrieval`, `:coverageLabel` | Shown on the webapp's Sources page |

**On a `:MatchRule`** (one per target schema)

| Term | Meaning |
| --- | --- |
| `:forTarget` | The target schema whose records the rule compares |
| `:targetNamespace`, `:mintedSubjectPrefix` | How the merged entities' IRIs are formed |
| `:hasHardCriterion [ :on <predicate> ]` | Both records must carry the identical value. Use single-valued fields |
| `:hasWeightedCriterion [ :on <predicate> ; :weight 1.0 ]` | Fuzzy text similarity between 0 and 1, multiplied by the weight. `:minSimilarity` sets a floor for one criterion |
| `:minScore` | The sum of the weighted criteria has to reach this for a match |
| `:matchAlgorithm` | `"token_set_ratio"` (default, ignores word order and extra words), `"token_sort_ratio"` or `"ratio"` (plain edit distance) |
| `:hasBlockingKey [ :on <predicate> ]` | Only compares records sharing this value. It reduces the number of comparisons and does not decide matches |

A rule without criteria merges nothing: every record stays its own entity.

**On the `:ResolveRule`**: `:defaultStrategy` picks one of the strategies
below for all fields; `:hasOverride [ :on <predicate> ; :strategy ... ]` sets
another one for a single field.

| Strategy | When merged records disagree on a value |
| --- | --- |
| `:longestValue` | Keep the longest (default) |
| `:alphabeticFirst` | Keep the first in alphabetical order |
| `:concatenateAll` | Join all distinct values into one, separated by commas |
| `:keepAll` | Keep every distinct value as its own statement |

**On the `:EnrichRule`** (optional): `:geocode <target schema>` looks up
coordinates for that schema's addresses, and `:inherit` names
`:InheritanceRule`s that fill a missing value from a linked entity (`:from`,
`:to`, `:through` the linking predicate, `:on` the fields).

**Environment variables** configure the geocoder at run time:
`GEOCODE_ENDPOINT`, `GEOCODE_DATASET`, `GEOCODE_DELAY_MS`,
`GEOCODE_REQUIRE_LOCAL`, `GEOCODE_CACHE_ONLY` and `GEOCODE_RETRY_MISSES`. See
the [Nominatim setup](tools/nominatim/README.md).

## Large datasets

Large sources cost run time and memory, and make incomplete harvests more
likely. The options per step, with their trade-offs:

**Fetch**
- `harvest({ partitions })`: split the query space when an API caps results per
  query. Caps are often undocumented and silent, so leave headroom.
- `emit`: sums each partition's reported total and fails the run on a
  shortfall.
- `limit`: marks a deliberate development cap so that check is skipped.
- `project`: trim records before writing. Prefer a size cap exempting mapped
  fields. The bulk sits in different fields in different slices, so deny-lists
  go stale.
- `:maxConcurrentSources` (default 3): sources fetch and lift as concurrent
  per-source chains. A source's lift starts as soon as its own fetch finishes.

*Caveat:* a long harvest against a large-response endpoint can hit a Node
`undici` assertion raised on a socket callback instead of a rejected promise, so
`retry` cannot see it and the process dies. Neither serialising nor
`connection: close` prevents it. Run each partition in a child process and
retry it; cache per partition so a crash costs one partition, not the run.

**Lift**: one JVM per raw file.
- `emit({ chunk })`: pack many documents per file to cut the JVM count.
- Chunked lifts are split back into one TTL per record automatically, and the
  lift selector is supplied from `emit`'s own wrapper. Keep `extract.sparql` in
  its unchunked form: anchoring patterns to a record and walking down from it
  is quadratic on an unsplit chunk.
- `:maxConcurrentLifts` (default 4): a global JVM budget across all sources. The
  two limits compose, so this one bounds the machine.

**Extract**: memory-bound, one store per file, one source at a time.

*Caveat:* a source's extracted quads accumulate in memory until that source is
written. Streaming them is not available: dedup and sort need the whole output.
This is the ceiling on a very large source.

Extract is deliberately not parallelised. It is CPU-bound JavaScript, so
concurrency measured 1.14x, and worker threads measured 0.46x, slower because
each worker has to re-import the query engine.

**Match**: all-pairs O(n²·k) without partitioning, ~10.6 µs per comparison.
- `:hasBlockingKey`: partitions the comparison space without deciding
  anything. Prefer it to a hard criterion: gating on a normalised name token
  would reject "Programme X" against "EU Programme X". A record with no blocking
  value is compared against everything rather than dropped.
- `:hasHardCriterion`: rejects outright. A valid partition, but only when
  differing values mean "not a match".
- `:maxMatchWorkers`: scoring fans out to worker threads above 200k pairs.
  Scoring parallelises where extract does not because it needs no query engine.

*Caveat:* a blocking key that is safe at your `:minScore` may not be below it.
Measure recall at the threshold you use.

## Limitations

What the engine does not do today:

- No scheduler. A run starts when someone or something calls the CLI.
- Stable entity IRIs need harvesting mode. They depend on
  `registry/identity.ttl` being kept and committed between runs. With
  `:harvestingModeActive false` every run mints from scratch. When a cluster
  splits, the console reports it; the history file has no event for it yet.
- Resolution only compares values. There is no
  "newest wins" or "this source wins" strategy.
- Hard match criteria compare one value per record, so they only work on
  single-valued fields.
- Nothing flows back to the sources. Conflicts and corrections are visible
  in the webapp and the published files, but no report is sent to a source.
- Provenance has gaps. Concatenated and corrected values and geocoded
  coordinates do not carry a per-value link back to a source record.
- Geocoding is one request per uncached address. Large address sets need
  your own Nominatim service.
- Extract holds one source in memory. That is the ceiling for a very large
  source, see [Large datasets](#large-datasets).
- Configuration is written by hand in Turtle. There is no editor for it.

## Roadmap

Open ideas without a schedule:

- Periodic harvesting with stable identities as the default way to run
- Resolve strategies that use recency or a preferred source
- Reports to the sources about conflicts and corrected values
- `@directory-builder/create`: an npm initializer scaffolding a new use case
- `@directory-builder/ui`: extract the webapp into its own package
