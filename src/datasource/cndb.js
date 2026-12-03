// Pure helpers that translate a CNDB file's names and integers into Spacewalk's
// terms. CNDBDatasource does the HDF5 reading; these do the bookkeeping, so it
// can be tested without a file. See development-notes/cndb-support.md.

// A CNDB chain is named replica<N>_chr<C>. ENCODE's files carry no chromosome in
// the Header, so the group name is the only place it is written down.
function chromosomeFromEnsembleGroupKey(ensembleGroupKey) {
    const match = /_(chr[^_]+)$/.exec(ensembleGroupKey)
    return match ? match[ 1 ] : undefined
}

// genomic_position is a flat list of start, end pairs, one pair per bead. The
// ramp is laid out by index, as for .sw, so every extent gets an equal slice.
// The HDF5 reader may hand back 64-bit values as BigInt; Number() takes both.
function genomicExtentListFromPositions(positions) {

    const integers = Array.from(positions, Number)

    const genomicExtentList = []
    for (let i = 0; i < integers.length; i += 2) {
        const [ startBP, endBP ] = [ integers[ i ], integers[ 1 + i ] ]
        genomicExtentList.push({ startBP, endBP, centroidBP: Math.floor((endBP + startBP) / 2), sizeBP: endBP - startBP })
    }

    const step = 1 / genomicExtentList.length
    genomicExtentList.forEach((genomicExtent, i) => {
        genomicExtent.start = i * step
        genomicExtent.interpolant = i * step + step / 2
        genomicExtent.end = (i + 1) * step
    })

    return genomicExtentList
}

// CNDB names its frames 1..N under spatial_position; Spacewalk counts traces
// 0..N-1, and that index is what sessions and share URLs store.
function frameNameForTraceIndex(traceIndex) {
    return `${ traceIndex + 1 }`
}

export { chromosomeFromEnsembleGroupKey, genomicExtentListFromPositions, frameNameForTraceIndex }
