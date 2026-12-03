// Pure helpers that translate a CNDB file's names and integers into Spacewalk's
// terms. CNDBDatasource does the HDF5 reading; these do the bookkeeping, so it
// can be tested without a file. See development-notes/cndb.md.

// A CNDB chain is named replica<N>_chr<C>. ENCODE's files carry no chromosome in
// the Header, so the group name is the only place it is written down.
function chromosomeFromEnsembleGroupKey(ensembleGroupKey) {
    const match = /_(chr[^_]+)$/.exec(ensembleGroupKey)
    return match ? match[ 1 ] : undefined
}

// The chain name split into the two things it names: which simulation run
// (the Replica) and which chromosome. Undefined for any other name.
function parseChainName(ensembleGroupKey) {
    const match = /^replica(\d+)_(chr[^_]+)$/.exec(ensembleGroupKey)
    return match ? { chromosome: match[ 2 ], replica: parseInt(match[ 1 ], 10) } : undefined
}

// Natural chromosome order: numbered chromosomes by number, then X, then Y,
// then anything else by name.
function chromosomeRank(chromosome) {
    const name = chromosome.replace(/^chr/, '')
    if (/^\d+$/.test(name)) return [ 0, parseInt(name, 10) ]
    if ('X' === name) return [ 1, 0 ]
    if ('Y' === name) return [ 2, 0 ]
    return [ 3, 0 ]
}

function compareChromosomes(a, b) {
    const [ [ classA, numberA ], [ classB, numberB ] ] = [ chromosomeRank(a), chromosomeRank(b) ]
    return classA - classB || numberA - numberB || a.localeCompare(b)
}

// The structured view the two-level picker shows: chromosomes in natural
// order, each with only the replicas the file holds, in numeric order, and the
// key that loads each. Undefined if any key is not a chain name, so the caller
// can fall back to the flat picker.
function replicaCatalogFromEnsembleGroupKeys(ensembleGroupKeys) {

    const replicasByChromosome = new Map()
    for (const key of ensembleGroupKeys) {
        const parsed = parseChainName(key)
        if (undefined === parsed) {
            return undefined
        }
        const { chromosome, replica } = parsed
        if (!replicasByChromosome.has(chromosome)) {
            replicasByChromosome.set(chromosome, [])
        }
        replicasByChromosome.get(chromosome).push({ replica, key })
    }

    return [ ...replicasByChromosome.keys() ]
        .sort(compareChromosomes)
        .map(chromosome => ({ chromosome, replicas: replicasByChromosome.get(chromosome).sort((a, b) => a.replica - b.replica) }))
}

// What a fresh load with no group requested opens.
function defaultEnsembleGroupKey(replicaCatalog) {
    const [ { replicas: [ { key } ] } ] = replicaCatalog
    return key
}

// The replicas the file holds for one chromosome, lowest first. Undefined if
// the catalog has no such chromosome.
function replicasForChromosome(replicaCatalog, chromosome) {
    return replicaCatalog.find(entry => chromosome === entry.chromosome)?.replicas
}

// Changing the chromosome keeps the current replica if the new chromosome has
// that chain, and otherwise takes its lowest replica.
function ensembleGroupKeyAfterChromosomeChange(replicaCatalog, chromosome, currentReplica) {
    const replicas = replicasForChromosome(replicaCatalog, chromosome)
    const kept = replicas.find(({ replica }) => currentReplica === replica)
    return (kept ?? replicas[ 0 ]).key
}

// The info panel's name for a group: chr7 · replica 3.
function ensembleGroupLabel(ensembleGroupKey) {
    const parsed = parseChainName(ensembleGroupKey)
    return parsed ? `${ parsed.chromosome } · replica ${ parsed.replica }` : ensembleGroupKey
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

export {
    chromosomeFromEnsembleGroupKey,
    genomicExtentListFromPositions,
    frameNameForTraceIndex,
    parseChainName,
    replicaCatalogFromEnsembleGroupKeys,
    defaultEnsembleGroupKey,
    replicasForChromosome,
    ensembleGroupKeyAfterChromosomeChange,
    ensembleGroupLabel,
}
