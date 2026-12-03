import { describe, it, expect } from 'vitest'
import { chromosomeFromEnsembleGroupKey, genomicExtentListFromPositions, frameNameForTraceIndex } from './cndb.js'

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
