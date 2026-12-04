import {FileUtils, URIUtils} from 'igv-utils'
import { ensembleGroupKeyAfterChromosomeChange, parseChainName, replicasForChromosome } from './datasource/cndb.js'

let traceURLlModal
let traceSelectModal
let ensembleGroupModal
let ensembleGroupSelectElement

// The ensemble-group picker: the flat select, or for CNDB the two-level
// Chromosome, then Replica picker in its place. See development-notes/cndb.md.
const ensembleGroupPicker = { flatElement: undefined, replicaElement: undefined, chromosomeSelect: undefined, replicaSelect: undefined, replicaCatalog: undefined, currentKey: undefined }

// Single source of truth for the "Load From List" picker: a curated JSON array
// of { name, url } entries living at the root of the Cloudflare R2 bucket. Add a
// hosted .sw to the picker by editing that file and re-uploading it — no app
// change or rebuild required. See development-notes/cloudflare-storage/.
const TRACE_LIST_MANIFEST_URL = 'https://pub-398373e8d1204c57beab2ae62ef6cc91.r2.dev/load-from-list.json'

function createSpacewalkFileLoaders ({ rootContainer, localFileInput, urlLoadModalId, traceModalId, ensembleGroupModalId, dropboxButton, fileLoader, getEnsembleIngestionController }) {

    // local file
    localFileInput.addEventListener('change', async () => {
        const [ file ] = localFileInput.files
        localFileInput.value = ''
        await fileLoader.load(file)
    });

    // URL
    traceURLlModal = createAndConfigureURLLoadModal(rootContainer, urlLoadModalId, async path => await fileLoader.load(path))

    // trace from select list
    traceSelectModal = createAndConfigureTraceSelectModal(rootContainer, traceModalId, async path => await fileLoader.load(path))

    // Ensemble group from select list
    ensembleGroupModal = createAndConfigureEnsembleGroupSelectModal(rootContainer, ensembleGroupModalId, getEnsembleIngestionController)

    // Dropbox
    dropboxButton.addEventListener('click', () => {

        const config =
            {
                success: async dbFiles => {

                    const paths = dbFiles.map(dbFile => dbFile.link)
                    const [ path ] = paths
                    await fileLoader.load(path)
                },
                cancel: () => {},
                linkType: 'preview',
                multiselect: false,
                folderselect: false,
            };

        Dropbox.choose( config );

    });

}

async function SpacewalkGetFilename(path){

    if (path instanceof File) {
        return path.name
    } else {
        const result = URIUtils.parseUri(path)
        return result.file;
    }

}

function createAndConfigureTraceSelectModal(parentElement, traceModalId, fileLoader) {

    const html =
        `<div id="${traceModalId}" class="modal fade">
        <div class="modal-dialog">
            <div class="modal-content">
                <div class="modal-header">
                    <div class="modal-title">Select File</div>
                    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                </div>
                <div class="modal-body">
                    <div>
                        <div class="input-group my-3">
                            <div class="spinner-border" style="display: none;">
                                <!-- spinner border-radius: .25rem; -->
                            </div>
                            <select class="form-select" title="Select an ensemble" data-width="100%">
                                <option value="" disabled selected hidden>Please select</option>
                            </select>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>`;

    const fragment = document.createRange().createContextualFragment(html)

    const traceSelectModalElement =  fragment.firstChild

    parentElement.appendChild(traceSelectModalElement)

    const modal = new bootstrap.Modal(traceSelectModalElement)

    const selectElement = traceSelectModalElement.querySelector('select')
    const spinner = traceSelectModalElement.querySelector('.spinner-border')

    selectElement.addEventListener('change', event => {

        event.stopPropagation()

        if ('' !== selectElement.value) {
            fileLoader(selectElement.value);
        }

        modal.hide();

    })

    // Lazily fetch the curated manifest the first time the modal opens, then
    // render each group as an <optgroup> section. The bucket's folder layout
    // (root traces, olga-dudchenko/ large ensembles, pointcloud/) maps to the
    // sections. Large files belong here on purpose: .sw is HDF5-indexed, so the
    // viewer range-reads a small snippet near-real-time regardless of total size.
    let didPopulate = false
    traceSelectModalElement.addEventListener('show.bs.modal', async () => {

        if (didPopulate) {
            return
        }

        spinner.style.display = 'block'

        try {
            const response = await fetch(TRACE_LIST_MANIFEST_URL)
            if (!response.ok) {
                throw new Error(`${response.status} ${response.statusText}`)
            }
            const { groups } = await response.json()
            populateTraceSelect(selectElement, groups)
            didPopulate = true
        } catch (error) {
            console.error(`Could not load file list from ${TRACE_LIST_MANIFEST_URL}:`, error)
            const option = document.createElement('option')
            option.textContent = 'Could not load file list'
            option.disabled = true
            selectElement.appendChild(option)
        } finally {
            spinner.style.display = 'none'
        }

    })

    return modal

}

// Render the manifest's groups as <optgroup> sections beneath the leading
// "Please select" placeholder, discarding any previously-rendered sections.
function populateTraceSelect(selectElement, groups) {

    selectElement.querySelectorAll('optgroup').forEach(group => group.remove())

    for (const { label, files } of groups) {

        const optgroup = document.createElement('optgroup')
        optgroup.label = label

        // Natural sort so embedded numbers order numerically (chr1, chr2 … chr10),
        // not lexically (chr1, chr10, chr2). Robust to whatever order the manifest
        // arrives in, so it survives regeneration.
        const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))

        for (const { name, url } of sorted) {
            const option = document.createElement('option')
            option.value = url
            option.textContent = name
            optgroup.appendChild(option)
        }

        selectElement.appendChild(optgroup)
    }
}

function createAndConfigureEnsembleGroupSelectModal(parentElement, ensembleGroupModalId, getEnsembleIngestionController) {

    const modalElement = createEnsembleGroupModalElement(ensembleGroupModalId)
    parentElement.appendChild(modalElement)

    const modal = new bootstrap.Modal(modalElement)

    ensembleGroupPicker.flatElement = modalElement.querySelector('.spacewalk-ensemble-group-flat')
    ensembleGroupPicker.replicaElement = modalElement.querySelector('.spacewalk-ensemble-group-replica')
    ensembleGroupPicker.chromosomeSelect = modalElement.querySelector('select[name="chromosome"]')
    ensembleGroupPicker.replicaSelect = modalElement.querySelector('select[name="replica"]')

    const selectElement = modalElement.querySelector('.spacewalk-ensemble-group-flat select')
    ensembleGroupSelectElement = selectElement

    const ingest = async ensembleGroupKey => {
        try {
            await getEnsembleIngestionController().ingestEnsembleGroup(ensembleGroupKey)
        } catch (error) {
            console.error('Failed to load ensemble group:', error)
        }
    }

    selectElement.addEventListener('change', async event => {
        event.stopPropagation()
        modal.hide()
        await ingest(selectElement.value)
    })

    // The two-level picker loads on every change and stays open, so the user
    // can flip through replicas. The selects are disabled while a group loads,
    // so loads never overlap.
    const ingestFromReplicaPicker = async ensembleGroupKey => {
        const { chromosomeSelect, replicaSelect } = ensembleGroupPicker
        chromosomeSelect.disabled = replicaSelect.disabled = true
        try {
            await ingest(ensembleGroupKey)
        } finally {
            chromosomeSelect.disabled = replicaSelect.disabled = false
            // A failed load leaves the previous group in place: show it.
            showReplicaPickerSelection(ensembleGroupPicker.currentKey)
        }
    }

    ensembleGroupPicker.chromosomeSelect.addEventListener('change', async event => {
        event.stopPropagation()
        const { replica } = parseChainName(ensembleGroupPicker.currentKey) ?? {}
        const key = ensembleGroupKeyAfterChromosomeChange(ensembleGroupPicker.replicaCatalog, ensembleGroupPicker.chromosomeSelect.value, replica)
        showReplicaPickerSelection(key)
        await ingestFromReplicaPicker(key)
    })

    ensembleGroupPicker.replicaSelect.addEventListener('change', async event => {
        event.stopPropagation()
        await ingestFromReplicaPicker(ensembleGroupPicker.replicaSelect.value)
    })

    return modal
}

// Fill the CNDB two-level picker. replicaCatalog comes from
// replicaCatalogFromEnsembleGroupKeys: chromosomes in natural order, each with
// only the replicas the file holds and the key that loads each.
// CNDBDatasource calls this directly on load, as it did updateEnsembleGroupSelect.
function updateReplicaPicker(replicaCatalog, currentEnsembleGroupKey) {

    // The Viewer page has no Ensemble Group modal, so no picker to fill.
    if (undefined === ensembleGroupPicker.flatElement) {
        return
    }

    ensembleGroupPicker.replicaCatalog = replicaCatalog

    ensembleGroupPicker.chromosomeSelect.innerHTML = ''
    for (const { chromosome } of replicaCatalog) {
        ensembleGroupPicker.chromosomeSelect.appendChild(new Option(chromosome, chromosome))
    }

    ensembleGroupPicker.flatElement.style.display = 'none'
    ensembleGroupPicker.replicaElement.style.display = ''

    showReplicaPickerSelection(currentEnsembleGroupKey)
}

// Set both dropdowns to a group: the chromosome, then that chromosome's
// replicas with the group's one chosen.
function showReplicaPickerSelection(ensembleGroupKey) {

    if (undefined === ensembleGroupPicker.replicaCatalog || undefined === ensembleGroupKey) {
        return
    }

    const { chromosome } = parseChainName(ensembleGroupKey) ?? {}
    const replicas = replicasForChromosome(ensembleGroupPicker.replicaCatalog, chromosome)
    if (undefined === replicas) {
        return
    }

    ensembleGroupPicker.chromosomeSelect.value = chromosome

    ensembleGroupPicker.replicaSelect.innerHTML = ''
    for (const { replica, key } of replicas) {
        ensembleGroupPicker.replicaSelect.appendChild(new Option(`${ replica }`, key))
    }
    ensembleGroupPicker.replicaSelect.value = ensembleGroupKey
}

// The group that is loaded now. CNDBDatasource calls this each time a group
// finishes loading, whoever asked for it (the picker, the Room), so the
// dropdowns follow even while the modal is open.
function setReplicaPickerCurrentGroup(ensembleGroupKey) {
    ensembleGroupPicker.currentKey = ensembleGroupKey
    showReplicaPickerSelection(ensembleGroupKey)
}

// Populate the flat ensemble-group <select> with a file's group keys, and show
// it in place of the CNDB two-level picker. SWBDatasource calls this directly on
// every load, as CNDBDatasource does for a file whose chains aren't all
// replica<N>_chr<C> — mirroring its direct
// updateEnsembleGroupDisplay() call in the same path (replaces the former
// DidLoadSWBEnsembleGroup event, whose sole subscriber was this select).
function updateEnsembleGroupSelect(ensembleGroupKeys) {

    // The Viewer page has no Ensemble Group modal, so no picker to fill.
    if (undefined === ensembleGroupPicker.flatElement) {
        return
    }

    ensembleGroupPicker.replicaCatalog = undefined
    ensembleGroupPicker.replicaElement.style.display = 'none'
    ensembleGroupPicker.flatElement.style.display = ''

    // discard pre-exisiting option elements
    ensembleGroupSelectElement.innerHTML = ''

    ensembleGroupSelectElement.appendChild(createPlaceholderOptionElement())

    // sort
    const sorted = ensembleGroupKeys.sort((a, b) => {
        // Extract the first number after the initial string
        const firstNumberA = parseInt(a.match(/^\D+(\d+)/)?.[1] || 0, 10);
        const firstNumberB = parseInt(b.match(/^\D+(\d+)/)?.[1] || 0, 10);

        // Extract the second number, whether it's foo23, foo_23, or foo_03
        const secondNumberA = parseInt(a.match(/\D(\d+)$/)?.[1] || 0, 10);
        const secondNumberB = parseInt(b.match(/\D(\d+)$/)?.[1] || 0, 10);

        // Sort by the first number, then by the second number
        return firstNumberA - firstNumberB || secondNumberA - secondNumberB;
    });

    for (const key of sorted ) {
        const html = `<option value=\"${ key }\">${ key }</option>`
        const fragment = document.createRange().createContextualFragment(html)
        ensembleGroupSelectElement.appendChild(fragment.firstChild)
    }
}

function createEnsembleGroupModalElement(ensembleGroupModalId) {

    const html =
        `<div id="${ ensembleGroupModalId }" class="modal fade">
        <div class="modal-dialog">
            <div class="modal-content">
                <div class="modal-header">
                    <div class="modal-title">Ensemble Group Selection</div>
                    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                </div>
                <div class="modal-body">
                    <div class="spacewalk-ensemble-group-flat">
                        <div class="input-group my-3">
                            <div class="spinner-border" style="display: none;"></div>
                            <select class="form-select" data-live-search="true" title="Select an ensemble group" data-width="100%"></select>
                        </div>
                    </div>
                    <div class="spacewalk-ensemble-group-replica" style="display: none;">
                        <div class="input-group my-3">
                            <label class="input-group-text" for="${ ensembleGroupModalId }-chromosome">Chromosome</label>
                            <select class="form-select" id="${ ensembleGroupModalId }-chromosome" name="chromosome"></select>
                        </div>
                        <div class="input-group my-3">
                            <label class="input-group-text" for="${ ensembleGroupModalId }-replica">Replica</label>
                            <select class="form-select" id="${ ensembleGroupModalId }-replica" name="replica"></select>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>`;

    const fragment = document.createRange().createContextualFragment(html)

    return fragment.firstChild
}

function createPlaceholderOptionElement() {
    const placeholderOption = document.createElement('option')
    placeholderOption.text = 'Please select'
    placeholderOption.disabled = true
    placeholderOption.selected = true
    placeholderOption.hidden = true
    return placeholderOption
}

function createAndConfigureURLLoadModal(root, id, input_handler) {

    const html =
        `<div id="${id}" class="modal fade">
            <div class="modal-dialog modal-lg">
                <div class="modal-content">
                    <div class="modal-header">
                        <div class="modal-title">Load URL</div>
                        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                    </div>
                    <div class="modal-body">
                        <div class="form-group">
                            <input type="text" class="form-control" placeholder="Enter URL">
                        </div>
                    </div>
                </div>
            </div>
        </div>`;

    root.insertAdjacentHTML('beforeend', html);

    const modalElement = document.getElementById(id);
    const inputElement = modalElement.querySelector('input');

    inputElement.addEventListener('change', function () {
        const path = inputElement.value;
        inputElement.value = "";

        const modalInstance = bootstrap.Modal.getInstance(modalElement);
        modalInstance.hide();

        input_handler(path);
    });

    return new bootstrap.Modal(modalElement)
}

export { createSpacewalkFileLoaders, createAndConfigureURLLoadModal, updateEnsembleGroupSelect, updateReplicaPicker, setReplicaPickerCurrentGroup }
