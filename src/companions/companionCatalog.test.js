import { describe, it, expect } from 'vitest'
import { findCompanionEntry, companionLoadPlan } from './companionCatalog.js'

// Invisible bookkeeping: which ensemble catalog entry, if any, holds the
// companions of the CNDB a person just loaded. See
// development-notes/cndb-companion-offer.md.

const A673 = {
    name: 'A673 — ENCFF837YND',
    url: 'https://encode-public.s3.amazonaws.com/2023/02/02/4f20cd70/ENCFF837YND.cndb',
    annotation: 'ENCSR733UHL',
    biosample: 'A673',
    companions: {
        bed: 'https://encode-public.s3.amazonaws.com/2023/02/28/72e6b3d3/ENCFF037QTG.bed.gz',
        hic: 'https://encode-public.s3.amazonaws.com/2023/02/02/4473df6a/ENCFF790FVC.hic'
    }
}

const sections = [
    { label: 'Traces — bucket root', files: [ { name: 'IMR90 chr21', url: 'https://r2.example/imr90.sw' } ] },
    { label: 'ENCODE CNDB — physical modeling', files: [ A673 ] }
]

describe('findCompanionEntry', () => {

    it('finds the entry for the S3 URL loaded from the list', () => {
        expect(findCompanionEntry(sections, A673.url)).toBe(A673)
    })

    it('finds it from a pasted encodeproject download URL', () => {
        const url = 'https://www.encodeproject.org/files/ENCFF837YND/@@download/ENCFF837YND.cndb'
        expect(findCompanionEntry(sections, url)).toBe(A673)
    })

    it('finds it from the name of a dropped or picked local file', () => {
        expect(findCompanionEntry(sections, { name: 'ENCFF837YND.cndb' })).toBe(A673)
    })

    it('finds nothing for a file with no ENCODE accession', () => {
        expect(findCompanionEntry(sections, 'https://r2.example/imr90.sw')).toBeUndefined()
        expect(findCompanionEntry(sections, { name: 'my-model.cndb' })).toBeUndefined()
    })

    it('finds nothing for an accession the catalog does not know', () => {
        expect(findCompanionEntry(sections, { name: 'ENCFF000AAA.cndb' })).toBeUndefined()
    })

    it('ignores entries without companions', () => {
        const bare = [ { label: 'x', files: [ { name: 'bare', url: 'https://x/ENCFF837YND.cndb' } ] } ]
        expect(findCompanionEntry(bare, A673.url)).toBeUndefined()
    })

    it('finds nothing when the catalog is missing', () => {
        expect(findCompanionEntry(undefined, A673.url)).toBeUndefined()
    })
})

describe('companionLoadPlan', () => {

    const { bed, hic } = A673.companions
    const nothing = { hicURL: undefined, igvTrackURLs: [], juiceboxTrackURLs: [] }

    it('loads everything when nothing is showing', () => {
        expect(companionLoadPlan(A673, nothing)).toEqual({ hic: true, juiceboxBed: true, igvBed: true, offer: true })
    })

    it('loads everything when Juicebox shows some other map', () => {
        const shown = { ...nothing, hicURL: 'https://x/other.hic' }
        expect(companionLoadPlan(A673, shown)).toEqual({ hic: true, juiceboxBed: true, igvBed: true, offer: true })
    })

    it('makes no offer when the map and the IGV BED are both showing', () => {
        const shown = { hicURL: hic, igvTrackURLs: [ bed ], juiceboxTrackURLs: [ bed ] }
        expect(companionLoadPlan(A673, shown).offer).toBe(false)
    })

    it('loads only the BED into IGV when only that is missing', () => {
        const shown = { hicURL: hic, igvTrackURLs: [], juiceboxTrackURLs: [ bed ] }
        expect(companionLoadPlan(A673, shown)).toEqual({ hic: false, juiceboxBed: false, igvBed: true, offer: true })
    })

    // Juicebox keeps its tracks when a new map loads, so a BED already there stays.
    it('reloads only the map when only the map is missing', () => {
        const shown = { hicURL: 'https://x/other.hic', igvTrackURLs: [ bed ], juiceboxTrackURLs: [ bed ] }
        expect(companionLoadPlan(A673, shown)).toEqual({ hic: true, juiceboxBed: false, igvBed: false, offer: true })
    })

    it('adds the BED to Juicebox when its map is showing without it', () => {
        const shown = { hicURL: hic, igvTrackURLs: [], juiceboxTrackURLs: [] }
        expect(companionLoadPlan(A673, shown)).toEqual({ hic: false, juiceboxBed: true, igvBed: true, offer: true })
    })
})
