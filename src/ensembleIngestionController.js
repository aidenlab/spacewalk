import GUIManager from './guiManager.js'
import PointCloud from './pointCloud.js'
import SpacewalkEventBus from './spacewalkEventBus.js'

/**
 * Orchestrates loading an ensemble (or switching ensemble groups) into the app.
 * Coordinates EnsembleManager, SceneManager, and the color-ramp material
 * provider. This isn't scene management per se — it's app-level glue that used
 * to live on SceneManager and made it harder to read.
 *
 * It has no knowledge of IGV. IGVPanel follows a load (genome swap, locus,
 * checkbox reset) by listening for DidLoadEnsembleFile.
 */
class EnsembleIngestionController {

    constructor({ ensembleManager, sceneManager, colorRampMaterialProvider, genomicNavigator, trackMaterialProvider }) {
        this.ensembleManager = ensembleManager
        this.sceneManager = sceneManager
        this.colorRampMaterialProvider = colorRampMaterialProvider
        this.genomicNavigator = genomicNavigator
        this.trackMaterialProvider = trackMaterialProvider
    }

    // genome: the assembly a caller names (#160). Only a CNDB ensemble, whose
    // header names none, reads it. Optional.
    async ingestEnsemblePath(url, traceKey, ensembleGroupKey, genome) {
        const { ensembleManager, sceneManager, colorRampMaterialProvider, genomicNavigator, trackMaterialProvider } = this
        sceneManager.isLoading = true
        try {
            await ensembleManager.loadURL(url, traceKey, ensembleGroupKey, genome)

            sceneManager.setupWithTrace(ensembleManager.currentTrace)
            sceneManager.configureRenderStyle(ensembleManager.isPointCloud === true ? PointCloud.renderStyle : GUIManager.getRenderStyleWidgetState())

            // Cached per-track color lists are keyed to the prior ensemble's
            // genomic extent. Drop them on full ensemble load — mismatched
            // lengths crash the blend loop, and an empty list crashes the
            // navigator repaint below.
            trackMaterialProvider.clearAllTracks()

            // Flip the viewer off the now-empty trackMaterialProvider before
            // anyone repaints through it (including the in-method repaint below
            // and the DidLoadEnsembleFile subscribers we notify at the end).
            sceneManager.setMaterialProvider(colorRampMaterialProvider)
            genomicNavigator.repaint()

            this.announceDidLoadEnsembleFile()
        } catch (error) {
            // Leave the prior scene intact and interactive rather than purging it.
            // The load throws before we touch any scene/ensemble state (datasource
            // .load() is the first await), so this is a clean rollback to the last
            // good state. purgeScene() would also dispose the gnomon/groundplane
            // fixtures, leaving isGood2Go() false and freezing the render loop. The
            // error surface is presented by the caller.
            console.error('Error loading ensemble:', error)
            throw error
        } finally {
            sceneManager.isLoading = false
        }
    }

    async ingestEnsembleGroup(ensembleGroupKey) {
        const { ensembleManager, sceneManager, colorRampMaterialProvider, genomicNavigator } = this
        sceneManager.isLoading = true
        try {
            await ensembleManager.loadEnsembleGroup(ensembleGroupKey)

            sceneManager.setupWithTrace(ensembleManager.currentTrace)
            sceneManager.configureRenderStyle(ensembleManager.isPointCloud === true ? PointCloud.renderStyle : GUIManager.getRenderStyleWidgetState())

            sceneManager.setMaterialProvider(colorRampMaterialProvider)
            genomicNavigator.repaint()

            this.announceDidLoadEnsembleFile()
        } catch (error) {
            // See ingestEnsemblePath: leave the prior scene intact rather than
            // purging it (which would freeze the render loop). Clean rollback.
            console.error('Error loading ensemble group:', error)
            throw error
        } finally {
            sceneManager.isLoading = false
        }
    }

    // Single source for DidLoadEnsembleFile. Both ingest paths announce here on
    // success, so no caller has to remember to post the event itself.
    announceDidLoadEnsembleFile() {
        const data = this.ensembleManager.createEventBusPayload()
        SpacewalkEventBus.globalBus.post({ type: 'DidLoadEnsembleFile', data })
    }
}

export default EnsembleIngestionController
