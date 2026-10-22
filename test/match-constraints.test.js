import { runMatch, HAS_MEMBER, MATCH_GRAPH } from "../src/pipeline/steps/match.js"
import { MAPPED_GRAPH } from "../src/pipeline/steps/map.js"
import { CDP, parseTtl } from "../src/utils.js"
import { Store, DataFactory as df } from "n3"
import assert from "node:assert/strict"
import { test } from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const prefixes = `
@prefix : <${CDP}> .
@prefix schema: <http://schema.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
`

const match = async (t, { records, protectedSources = ["alpha"], curation = "", criteria =
    ':hasWeightedCriterion [ :on schema:name ; :weight 1.0 ]' }) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "match-constraints-"))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    const defStore = new Store(parseTtl(`${prefixes}
        :federation :harvestingModeActive false ; :maxMatchWorkers 1 .
        :alpha a :Source ; :dedupWithinSource ${!protectedSources.includes("alpha")} .
        :beta a :Source ; :dedupWithinSource ${!protectedSources.includes("beta")} .
        :thing a :TargetSchema ; :targetClass schema:Thing .
        :rule a :MatchRule ; :forTarget :thing ;
            :targetNamespace "urn:entity:" ; :mintedSubjectPrefix "thing-" ;
            :matchAlgorithm "ratio" ; :minScore 0.5 ;
            ${criteria} .
        ${curation}
    `))
    const store = new Store()
    for (const [id, source, name] of records) {
        for (const q of parseTtl(`${prefixes}
            :${id} a schema:Thing ; :fromSource :${source}
                ${name == null ? "" : `; schema:name ${JSON.stringify(name)}`} .
        `)) store.addQuad(df.quad(q.subject, q.predicate, q.object, MAPPED_GRAPH))
    }
    await runMatch({ store, defStore, abs: p => path.join(root, p) }, "matches.ttl", "registry.ttl", "history.ttl")
    const groups = new Map()
    for (const q of store.getQuads(null, HAS_MEMBER, null, MATCH_GRAPH)) {
        if (!groups.has(q.subject.value)) groups.set(q.subject.value, [])
        groups.get(q.subject.value).push(q.object.value.slice(CDP.length))
    }
    return [...groups.values()].map(m => m.sort()).sort((a, b) => a[0].localeCompare(b[0]))
}

const identical = [
    ["a", "alpha", "Advice Centre"],
    ["b", "beta", "Advice Centre"],
    ["c", "alpha", "Advice Centre"],
]

test("differentFrom prevents a match through a third record", async t => {
    assert.deepEqual(await match(t, {
        records: identical, protectedSources: [], curation: ":a owl:differentFrom :c .",
    }), [["a", "b"], ["c"]])
})

test("a protected source keeps separate IDs apart, with strongest matches first", async t => {
    const records = [
        ["a", "alpha", "Advice Centre North"],
        ["b", "beta", "Advice Centre South"],
        ["c", "alpha", "Advice Centre South"],
    ]
    for (const order of [records, [...records].reverse()]) {
        assert.deepEqual(await match(t, { records: order }), [["a"], ["b", "c"]])
    }
    for (const order of [identical, [...identical].reverse()]) {
        assert.deepEqual(await match(t, { records: order }), [["a", "b"], ["c"]])
    }
})

test("sameAs permits a same-source exception without allowing further duplicates", async t => {
    assert.deepEqual(await match(t, {
        records: [...identical, ["d", "alpha", "Advice Centre"]],
        curation: ":a owl:sameAs :c .",
    }), [["a", "b", "c"], ["d"]])
})

test("both protected sources retain their constraints after clusters join", async t => {
    assert.deepEqual(await match(t, {
        protectedSources: ["alpha", "beta"],
        records: [
            ["a", "alpha", "Advice Centre North"],
            ["b", "beta", "Advice Centre North"],
            ["c", "alpha", "Advice Centre South"],
            ["d", "beta", "Advice Centre South"],
        ],
    }), [["a", "b"], ["c", "d"]])
})

test("exact-key matches propagate curated equivalences to same-source siblings", async t => {
    const records = [
        ["a", "alpha", "Stromstra0e 47"],
        ["b", "beta", "Stromstraße 47"],
        ["c", "alpha", "Stromstraße 47"],
    ]
    const criteria = ':hasHardCriterion [ :on schema:name ]'
    assert.deepEqual(await match(t, {
        records, criteria, curation: ":a owl:sameAs :b .",
    }), [["a", "b", "c"]])
    assert.deepEqual(await match(t, {
        records, criteria, curation: ":a owl:sameAs :b ; owl:differentFrom :c .",
    }), [["a", "b"], ["c"]])
})

test("optional hard criteria retain the guard because missing values can bridge different keys", async t => {
    assert.deepEqual(await match(t, {
        records: [
            ["a", "alpha", "North"],
            ["b", "beta", null],
            ["c", "alpha", "South"],
        ],
        criteria: ':hasHardCriterion [ :on schema:name ; :optional true ]',
    }), [["a", "b"], ["c"]])
})

test("contradictory sameAs and differentFrom instructions fail clearly", async t => {
    for (const curation of [
        ":a owl:sameAs :c ; owl:differentFrom :c .",
        ":a owl:sameAs :b ; owl:differentFrom :c . :b owl:sameAs :c .",
    ]) {
        await assert.rejects(match(t, { records: identical, curation }), /owl:sameAs.*contradicts owl:differentFrom/)
    }
})

test("sources permitting self-deduplication still merge matching records", async t => {
    assert.deepEqual(await match(t, { records: identical, protectedSources: [] }), [["a", "b", "c"]])
})
