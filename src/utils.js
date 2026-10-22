// Shared helpers used by both the Node engines and instance webapps (browser),
// exported as "@directory-builder/core/utils". Keep this file browser-safe —
// no `fs`, no Node-only APIs. File-IO helpers belong in their consumer.

import { Parser } from "n3"

// The engine's vocabulary namespace (config, journals, cdp: in artifacts).
export const CDP = "https://civic-data.de/pipeline#"

// ---- Namespaces ----------------------------------------------------------
// Every namespace the engine itself names, spelled once: the prefix maps handed
// to the Turtle writer, the @prefix headers of the journals it hand-writes, the
// SPARQL headers the map step builds and the publication.ttl draft all pick from
// here through prefixes(). An instance's own vocabularies are deliberately
// absent — the engine cannot know them, so a file derived from a config takes
// them from that config's own declarations instead (prefixesOf).
export const NAMESPACES = {
    cdp:      CDP,
    // The default target namespace of a federated directory. An instance states
    // its own as :targetNamespace, and the steps that write entity IRIs pass
    // that through as cdf: instead; this is the fallback the shorteners assume.
    cdf:      "https://civic-data.de/federated-directory#",
    schema:   "http://schema.org/",
    foaf:     "http://xmlns.com/foaf/0.1/",
    dct:      "http://purl.org/dc/terms/",
    dcat:     "http://www.w3.org/ns/dcat#",
    dcatde:   "http://dcat-ap.de/def/dcatde/",
    dcatap:   "http://data.europa.eu/r5r/",
    vcard:    "http://www.w3.org/2006/vcard/ns#",
    rdf:      "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
    rdfs:     "http://www.w3.org/2000/01/rdf-schema#",
    owl:      "http://www.w3.org/2002/07/owl#",
    skos:     "http://www.w3.org/2004/02/skos/core#",
    xsd:      "http://www.w3.org/2001/XMLSchema#",
    prov:     "http://www.w3.org/ns/prov#",
    "p-plan": "http://purl.org/net/p-plan#",
    // SPARQL Anything's Facade-X data namespace: the lifted RDF's field IRIs.
    xyz:      "http://sparql.xyz/facade-x/data/",
    // EU and DCAT-AP.de authority tables, for the published catalog's code lists.
    theme:    "http://publications.europa.eu/resource/authority/data-theme/",
    freq:     "http://publications.europa.eu/resource/authority/frequency/",
    pgl:      "http://dcat-ap.de/def/politicalGeocoding/Level/",
}

// {prefix: namespace} for the named prefixes only — what a writer or query
// header needs, without restating an IRI. Unknown names throw rather than
// yielding an undefined namespace that would silently stop abbreviating.
export const prefixes = (...names) => Object.fromEntries(names.map((name) => {
    if (!NAMESPACES[name]) throw new Error(`unknown prefix "${name}" — add it to NAMESPACES in utils.js`)
    return [name, NAMESPACES[name]]
}))

// The vocabularies DCAT-AP.de catalog metadata is written in. One bundle for
// both ends of publishing: the publication.ttl draft declares these, and the
// publish step abbreviates the catalog with them — so a draft and the catalog
// derived from it cannot disagree about what a prefix means.
export const PUBLICATION_PREFIXES =
    prefixes("dcat", "dct", "dcatde", "dcatap", "vcard", "foaf", "theme", "freq", "pgl")

const RDF_TYPE = `${NAMESPACES.rdf}type`

export const localName = (iri) => iri.replace(/^.*[#/]/, "")

// ---- Path conventions ----------------------------------------------------
// All file paths follow from the source name (the :Source IRI's local name
// minus its "Source" suffix): a source's artefacts live in sources/<name>/,
// its data flows through data/ingest/ and data/pipeline/ under the same name.

export const sourceName = (sourceIri) => localName(sourceIri).replace(/Source$/, "")

export const sourceGraph = (name) => `urn:source:${name}`

// Local name of the step IRIs the engines mint when journaling their run
// (ingest-log.ttl / federate-log.ttl): ("fetch", "caritas") → "fetchCaritas".
// Shared so the journals' cross-file p-plan:isPrecededBy references line up.
export const stepIri = (type, name) => type + name[0].toUpperCase() + name.slice(1)

// Journal of executed pipeline steps, recorded as a side effect of running
// them: step() executes fn and only then keeps the entry, so a step appears
// in the journal iff it ran, and the isPrecededBy edges are the IRIs actual
// execution threaded through (cross-engine edges reference the other
// journal's IRIs via stepIri). Per-source steps mint stepIri(type, source
// name), singletons "<type>Step". toTurtle() emits the p-plan triples; the
// engine owns its file's prefix header.
export function stepJournal() {
    const steps = []
    return {
        async step(type, { source, after = [] } = {}, fn) {
            const iri = source ? stepIri(type, sourceName(source)) : `${type}Step`
            await fn()
            steps.push({ iri, type, source, after })
            return iri
        },
        toTurtle: () => steps.map((s) =>
            `:${s.iri} a :${s.type[0].toUpperCase()}${s.type.slice(1)}, p-plan:Step` +
            (s.source ? ` ; :fromSource :${localName(s.source)}` : "") +
            (s.after.length ? ` ; p-plan:isPrecededBy ${s.after.map((a) => `:${a}`).join(", ")}` : "") +
            " .").join("\n"),
    }
}

// Engine invariant, mirrored for display: the lift step always emits Turtle
// (ingest.js invokes SPARQL Anything with -f TTL).
export const LIFTED_FORMAT = "http://publications.europa.eu/resource/authority/file-type/RDF_TURTLE"

export const PATHS = {
    federation:     "config/federation.ttl",
    curation:       "config/curation.ttl",
    publication:    "config/publication.ttl",
    registry:       "registry/identity.ttl",
    registryHistory: "registry/history.ttl",
    geocache:       "registry/geocache.json",
    about:          "webapp/content/about.md",
    apis:           "webapp/content/apis.md",
    query:          "webapp/content/query.sparql",
    queryExamples:  "webapp/content/query-examples.ttl",
    fetchScript: (name) => `sources/${name}/fetch.js`,
    exporter:    (name) => `webapp/exporters/${name}.js`,
    staticDir:   (name) => `sources/${name}/static/`,
    extractQuery:  (name) => `sources/${name}/extract.sparql`,
    extractModule: (name) => `sources/${name}/extract.js`,
    transform:   (name, t) => `sources/${name}/transform-${t}.sparql`,
    raw:         (name) => `data/ingest/raw/${name}/`,
    lifted:      (name) => `data/ingest/lifted/${name}/`,
    extracted:     (name) => `data/pipeline/extracted/${name}.ttl`,
    preparation: (name) => `data/pipeline/preparation/${name}.ttl`,
    ingestLog:   "data/ingest/ingest-log.ttl",
    federateLog: "data/pipeline/federate-log.ttl",
    mappingQueries: "data/pipeline/direct-mapping-queries/",
    defaultExtractQuery: (name) => `data/pipeline/default-extract-queries/${name}.sparql`,
    mapped:      "data/pipeline/mapped.ttl",
    matches:     "data/pipeline/matches.ttl",
    merged:      "data/pipeline/merged.ttl",
    entitySources: "data/pipeline/entity-sources.json",
    webappData:  "data/webapp",
    webappIndex: "data/webapp/index.json",
    mergeChunk: (number) => `data/webapp/merge-${number}.json`,
    directoryChunk: (number) => `data/webapp/directory-${number}.json`,
    matchIndex: "data/webapp/match-index.json",
    matchChunk: (number) => `data/webapp/match-${number}.json`,
    provenance:  "data/provenance.ttl",
    resolved:    "data/pipeline/resolved.ttl",
    final:       "data/directory.ttl",
    catalog:     "data/catalog.ttl",
    targetVocabulary: "data/target-vocabulary.ttl",
    validationReport: "data/pipeline/validation-report.ttl",
}

// Format family of a file-type IRI (EU file-type authority): the code before
// any "_", used as a short display label — .../RDF_TURTLE -> "RDF", .../JSON -> "JSON".
export const formatFamily = (iri) => localName(iri).split("_")[0]

export const parseTtl = (turtle) => new Parser().parse(turtle)

// {prefix: namespace} declared in a Turtle document's @prefix/PREFIX lines.
// Textual on purpose: n3's Parser only reports prefixes via callbacks, which
// turn parsing asynchronous — and this must stay sync (top-level module init).
export const prefixesOf = (turtle) =>
    Object.fromEntries([...turtle.matchAll(/^\s*@?prefix\s+([\w-]*):\s*<([^>]*)>/gim)].map(([, p, ns]) => [p, ns]))

// {prefix: namespace} → "PREFIX p1: <ns1>\nPREFIX p2: <ns2>"
export const buildPrefixBlock = (prefixMap) =>
    Object.entries(prefixMap).map(([p, ns]) => `PREFIX ${p}: <${ns}>`).join("\n")

// The same as a Turtle header, IRIs column-aligned: the shape of the @prefix
// blocks in the hand-written journals and the drafted config. "" is the default
// prefix, which each writer binds to whatever its file is about.
export const turtlePrefixBlock = (prefixMap) => {
    const width = Math.max(...Object.keys(prefixMap).map((p) => p.length + 1))
    return Object.entries(prefixMap).map(([p, ns]) => `@prefix ${`${p}:`.padEnd(width)} <${ns}> .`).join("\n")
}

// Returns the IRI shortened against the supplied {prefix: namespace} map,
// or the original IRI verbatim if no prefix matches.
export const shrink = (iri, prefixMap) => {
    for (const [p, ns] of Object.entries(prefixMap)) {
        if (iri.startsWith(ns)) return `${p}:${iri.slice(ns.length)}`
    }
    return iri
}

// Objects of every `predIri` triple, deduped, in encounter order. RDF has no
// statement order, but Turtle parse order preserves it — so the federation's
// :hasSource declaration order is meaningful and governs source ordering
// everywhere (engine runs, journals, webapp lanes/cards).
export const objectsOf = (quads, predIri) =>
    [...new Set(quads.filter((q) => q.predicate.value === predIri).map((q) => q.object.value))]

// The federation's sources minus any switched off with `:enabled false`, in
// :hasSource declaration order — the source list engines and webapp run on.
export const enabledSources = (quads) => {
    const disabled = new Set(quads.filter((q) => q.predicate.value === `${CDP}enabled` && q.object.value === "false").map((q) => q.subject.value))
    return objectsOf(quads, `${CDP}hasSource`).filter((iri) => !disabled.has(iri))
}

// The source's skolem key for the default extract: the :fieldPath of the
// SourceField flagged :iriSource true. The flag names the mint key directly,
// decoupled from output semantics: a field can be the IRI key without being
// mapped to schema:identifier (e.g. a record minted from its postal code), and
// vice versa. Walks the source's :hasField and the :hasField of any :hasEntity
// it declares. Undefined when no field is flagged.
//
// Source granularity (first flagged field wins) is enough: a multi-entity
// source mints via a custom extract.sparql, so only extract-less (single-entity,
// flat) sources reach the default extract — and those have one key field.
export const identifierField = (quads, sourceIri) => {
    const o = (s, p) => quads.filter((q) => q.subject.value === s && q.predicate.value === `${CDP}${p}`).map((q) => q.object.value)
    const fields = [
        ...o(sourceIri, "hasField"),
        ...o(sourceIri, "hasEntity").flatMap((e) => o(e, "hasField")),
    ]
    for (const f of fields) {
        if (o(f, "iriSource")[0] === "true") return o(f, "fieldPath")[0]
    }
}

// Set of subjects typed `rdf:type typeIri`. Iteration order = encounter order.
export function subjectsOfType(quads, typeIri) {
    const out = new Set()
    for (const q of quads) {
        if (q.predicate.value === RDF_TYPE && q.object.value === typeIri) out.add(q.subject.value)
    }
    return out
}

// Map<subjectIri, Set<typeIri>> for every typed subject in quads.
export function typesOf(quads) {
    const out = new Map()
    for (const q of quads) {
        if (q.predicate.value !== RDF_TYPE) continue
        let set = out.get(q.subject.value)
        if (!set) { set = new Set(); out.set(q.subject.value, set) }
        set.add(q.object.value)
    }
    return out
}

// Map<subjectIri, Map<predicateIri, valueString[]>>. Values come from
// q.object.value, so literals and IRIs both render as strings. Insertion order
// of the outer Map = encounter order of subjects in quads.
export function groupBySubject(quads, { literalsOnly = false } = {}) {
    const out = new Map()
    for (const q of quads) {
        if (literalsOnly && q.object.termType !== "Literal") continue
        const s = q.subject.value
        let row = out.get(s)
        if (!row) { row = new Map(); out.set(s, row) }
        const p = q.predicate.value
        let arr = row.get(p)
        if (!arr) { arr = []; row.set(p, arr) }
        arr.push(q.object.value)
    }
    return out
}
