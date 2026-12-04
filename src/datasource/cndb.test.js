import { describe, it, expect } from 'vitest'
import {
    chromosomeFromEnsembleGroupKey,
    genomicExtentListFromPositions,
    frameNameForTraceIndex,
    parseChainName,
    replicaCatalogFromEnsembleGroupKeys,
    defaultEnsembleGroupKey,
    replicasForChromosome,
    ensembleGroupKeyAfterChromosomeChange,
    ensembleGroupLabel,
} from './cndb.js'

// Invisible bookkeeping: how a CNDB file's names and integers become
// Spacewalk's chromosome, genomic extents and trace indices. Pure — no HDF5.
describe('chromosomeFromEnsembleGroupKey', () => {

    it('reads the chromosome from a replica<N>_chr<C> group name', () => {
        expect(chromosomeFromEnsembleGroupKey('replica10_chr1')).toBe('chr1')
        expect(chromosomeFromEnsembleGroupKey('replica3_chrX')).toBe('chrX')
        expect(chromosomeFromEnsembleGroupKey('replica1_chr22')).toBe('chr22')
    })

    it('is undefined for a group name that names no chromosome', () => {
        expect(chromosomeFromEnsembleGroupKey('replica1')).toBeUndefined()
        expect(chromosomeFromEnsembleGroupKey('spatial_position')).toBeUndefined()
    })
})

describe('genomicExtentListFromPositions', () => {

    // The first rows of ENCFF841VHH's replica10_chr1/genomic_position: flat
    // start, end pairs, one pair per bead.
    const positions = [ 1, 50001, 50001, 100001 ]

    it('makes one genomic extent per start, end pair', () => {
        const [ a, b ] = genomicExtentListFromPositions(positions)
        expect(a).toMatchObject({ startBP: 1, endBP: 50001, centroidBP: 25001, sizeBP: 50000 })
        expect(b).toMatchObject({ startBP: 50001, endBP: 100001, centroidBP: 75001, sizeBP: 50000 })
    })

    it('lays the extents out evenly along the ramp by index', () => {
        const [ a, b ] = genomicExtentListFromPositions(positions)
        expect(a).toMatchObject({ start: 0, interpolant: 0.25, end: 0.5 })
        expect(b).toMatchObject({ start: 0.5, interpolant: 0.75, end: 1 })
    })

    it('accepts 64-bit integers as the HDF5 reader returns them', () => {
        const [ a ] = genomicExtentListFromPositions([ 1n, 50001n ])
        expect(a).toMatchObject({ startBP: 1, endBP: 50001 })
    })
})

describe('frameNameForTraceIndex', () => {

    // CNDB names its frames 1..N under spatial_position; Spacewalk counts
    // traces 0..N-1. Sessions and share URLs store the trace index.
    it('names the frame for a trace index', () => {
        expect(frameNameForTraceIndex(0)).toBe('1')
        expect(frameNameForTraceIndex(9998)).toBe('9999')
    })
})

describe('parseChainName', () => {

    it('splits a chain name into its chromosome and replica', () => {
        expect(parseChainName('replica3_chr7')).toEqual({ chromosome: 'chr7', replica: 3 })
        expect(parseChainName('replica20_chrX')).toEqual({ chromosome: 'chrX', replica: 20 })
    })

    it('is undefined for a name that is not replica<N>_chr<C>', () => {
        expect(parseChainName('spatial_position')).toBeUndefined()
        expect(parseChainName('replica1')).toBeUndefined()
        expect(parseChainName('chr7')).toBeUndefined()
    })
})

describe('replicaCatalogFromEnsembleGroupKeys', () => {

    it('lists chromosomes in natural order: chr1…chr22, then X, Y, then anything else', () => {
        const keys = [ 'replica1_chrY', 'replica1_chr10', 'replica1_chrM', 'replica1_chrX', 'replica1_chr2', 'replica1_chr1', 'replica1_chr22' ]
        const index = replicaCatalogFromEnsembleGroupKeys(keys)
        expect(index.map(({ chromosome }) => chromosome)).toEqual([ 'chr1', 'chr2', 'chr10', 'chr22', 'chrX', 'chrY', 'chrM' ])
    })

    it('lists each chromosome\'s replicas in numeric order, with the key that loads each', () => {
        const index = replicaCatalogFromEnsembleGroupKeys([ 'replica10_chr1', 'replica2_chr1', 'replica1_chr1' ])
        expect(index).toEqual([
            { chromosome: 'chr1', replicas: [
                { replica: 1, key: 'replica1_chr1' },
                { replica: 2, key: 'replica2_chr1' },
                { replica: 10, key: 'replica10_chr1' },
            ] },
        ])
    })

    // ENCFF841VHH has no replica2_chr13: the picker must never offer it.
    it('offers only the chains the file holds', () => {
        const keys = [ 'replica1_chr12', 'replica2_chr12', 'replica3_chr12', 'replica1_chr13', 'replica3_chr13' ]
        const chr13 = replicaCatalogFromEnsembleGroupKeys(keys).find(({ chromosome }) => 'chr13' === chromosome)
        expect(chr13.replicas.map(({ replica }) => replica)).toEqual([ 1, 3 ])
    })

    it('is undefined when any key is not a replica<N>_chr<C> chain name', () => {
        expect(replicaCatalogFromEnsembleGroupKeys([ 'replica1_chr1', 'spatial_position' ])).toBeUndefined()
    })
})

describe('defaultEnsembleGroupKey', () => {

    // HDF5 order puts replica10_chr1 first in ENCODE files; a fresh load opens
    // the first chromosome in natural order and its lowest replica instead.
    it('is the lowest replica of the first chromosome in natural order', () => {
        const index = replicaCatalogFromEnsembleGroupKeys([ 'replica10_chr1', 'replica3_chrX', 'replica2_chr1', 'replica1_chr2' ])
        expect(defaultEnsembleGroupKey(index)).toBe('replica2_chr1')
    })
})

describe('ensembleGroupKeyAfterChromosomeChange', () => {

    // As ENCFF841VHH: replica2_chr13 is missing.
    const index = replicaCatalogFromEnsembleGroupKeys([ 'replica1_chr12', 'replica2_chr12', 'replica3_chr12', 'replica3_chr13', 'replica4_chr13' ])

    it('keeps the current replica when the new chromosome has it', () => {
        expect(ensembleGroupKeyAfterChromosomeChange(index, 'chr13', 3)).toBe('replica3_chr13')
    })

    it('falls back to the lowest replica the new chromosome has', () => {
        expect(ensembleGroupKeyAfterChromosomeChange(index, 'chr13', 2)).toBe('replica3_chr13')
    })
})

describe('ensembleGroupLabel', () => {

    it('names the chromosome, then the replica', () => {
        expect(ensembleGroupLabel('replica7_chr12')).toBe('chr12 · replica 7')
    })

    it('is the key itself for a name that is not a chain name', () => {
        expect(ensembleGroupLabel('spatial_position')).toBe('spatial_position')
    })
})

describe('replicasForChromosome', () => {

    // The picker may hold the previous file's catalog while a new file's group
    // is announced: an unknown chromosome must not throw.
    it('is undefined for a chromosome the catalog does not hold', () => {
        const catalog = replicaCatalogFromEnsembleGroupKeys([ 'replica1_chr1' ])
        expect(replicasForChromosome(catalog, 'chr2')).toBeUndefined()
        expect(replicasForChromosome(catalog, 'chr1')).toEqual([ { replica: 1, key: 'replica1_chr1' } ])
    })
})
