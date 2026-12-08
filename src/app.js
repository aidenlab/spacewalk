import { SessionService } from "./sessionServices.js"
import SessionBootstrapper from "./sessionBootstrapper.js"
import { showGlobalSpinner, hideGlobalSpinner } from './utils/utils.js'
import UIBootstrapper from "./initializers/uiBootstrapper.js"
import PanelInitializer from "./initializers/panelInitializer.js"
import assembleViewer from "./viewer.js"
import CompanionOffer from "./companions/companionOffer.js"
import LoadCompanionsAutomatically from "./companions/loadCompanionsAutomatically.js"
import { fetchLoadFromListGroups } from "./loadFromListManifest.js"

/**
 * The full Spacewalk app: the 3D viewer, assembled by assembleViewer(), plus
 * the app chrome (navbar, hand loading, sessions, sharing) and the companion
 * panels (IGV, Juicebox) attached to the viewer through the ports.
 * All shared state lives on the App instance and is passed to consumers
 * via constructor injection.
 */
class App {
    constructor() {

        // The 3D viewer and the parts of it the app reaches for
        this.viewer = null;
        this.ensembleManager = null;
        this.sceneManager = null;
        this.trackMaterialProvider = null;
        this.colorRampMaterialProvider = null;
        this.genomicNavigator = null;
        this.cameraLightingRig = null;
        this.ensembleIngestionController = null;

        // Services
        this.liveContactMapService = null;
        this.liveDistanceMapService = null;
        this.sessionService = null;
        this.sessionBootstrapper = null;
        this.companionOffer = null;

        // Panels
        this.juiceboxPanel = null;
        this.igvPanel = null;

        // Initializers
        this.uiBootstrapper = null;
        this.panelInitializer = null;
    }

    async initialize() {
        showGlobalSpinner();

        // The 3D viewer, whole on its own
        const canvasContainer = document.getElementById('spacewalk-threejs-canvas-container')
        const traceContainer = document.getElementById('spacewalk-threejs-trace-navigator-container');
        this.viewer = await assembleViewer({ canvasContainer, traceContainer, storage: localStorage });
        this.assignViewer(this.viewer);

        // Enable drag-and-drop of .sw and .cndb files onto the 3D viewer
        this.initializeDragAndDrop(canvasContainer);

        // App chrome: navbar, hand loading, sessions, sharing
        const rootContainer = document.getElementById('spacewalk-root-container')
        this.uiBootstrapper = new UIBootstrapper(this);
        await this.uiBootstrapper.initialize(rootContainer);

        // Initialize track widgets (needs to be done after UI but before panels)
        this.uiBootstrapper.initializeTrackWidgets();

        // Attach the companion panels (IGV, Juicebox) to the viewer
        this.panelInitializer = new PanelInitializer(this);
        const panelObjects = await this.panelInitializer.initialize(rootContainer, this.viewer);
        this.assignPanelObjects(panelObjects);

        this.uiBootstrapper.initializeFullscreenMode(traceContainer);

        // Load session from URL parameters if present
        await this.sessionBootstrapper.run(window.location.href);

        hideGlobalSpinner();

        // Signal readiness to opener (e.g., swtool) and listen for incoming files
        this.initializePostMessageListener();

        this.viewer.startRenderLoop();
    }

    assignViewer(viewer) {
        this.ensembleManager = viewer.ensembleManager;
        this.sceneManager = viewer.sceneManager;
        this.trackMaterialProvider = viewer.trackMaterialProvider;
        this.colorRampMaterialProvider = viewer.colorRampMaterialProvider;
        this.genomicNavigator = viewer.genomicNavigator;
        this.cameraLightingRig = viewer.cameraLightingRig;
        this.ensembleIngestionController = viewer.ensembleIngestionController;
    }

    /**
     * Panel assignment hook called during panel initialization so dependent
     * services (e.g. live map services) can resolve panels via appContext
     * before assignPanelObjects runs.
     */
    populatePanelVariable(name, value) {
        this[name] = value;
    }

    assignPanelObjects(panelObjects) {
        // Panels were already assigned via populatePanelVariable
        this.liveContactMapService = panelObjects.liveContactMapService;
        this.liveDistanceMapService = panelObjects.liveDistanceMapService;

        this.sessionService = new SessionService({
            ensembleManager: this.ensembleManager,
            sceneManager: this.sceneManager,
            igvPanel: this.igvPanel,
            juiceboxPanel: this.juiceboxPanel,
            trackMaterialProvider: this.trackMaterialProvider,
            cameraLightingRig: this.cameraLightingRig,
            ensembleIngestionController: this.ensembleIngestionController,
        });

        this.sessionBootstrapper = new SessionBootstrapper({
            loadEnsembleFile: (...args) => this.loadFreshEnsemble(...args),
            sessionService: this.sessionService,
        });

        const loadCompanionsAutomatically = new LoadCompanionsAutomatically(localStorage);
        this.companionOffer = new CompanionOffer({
            igvPanel: this.igvPanel,
            juiceboxPanel: this.juiceboxPanel,
            loadCompanionsAutomatically,
            fetchGroups: fetchLoadFromListGroups,
            root: document.getElementById('spacewalk-main'),
        });
        initializeLoadCompanionsAutomaticallyCheckbox(loadCompanionsAutomatically);
    }

    /**
     * A fresh load the person started: Load URL, Load From List, local file,
     * Dropbox, drag-and-drop, ?file= and the spacewalk-load postMessage. Once the
     * ensemble is in, a CNDB with known companions gets the companion offer.
     * Session restore, Share URLs, group changes and Rooms ingest directly and
     * get no offer. Rejects if the ensemble cannot be loaded.
     */
    async loadFreshEnsemble(fileOrPath, traceKey, ensembleGroupKey, genome) {
        await this.ensembleIngestionController.ingestEnsemblePath(fileOrPath, traceKey, ensembleGroupKey, genome);
        this.companionOffer?.afterFreshLoad(fileOrPath);
    }

    initializePostMessageListener() {
        if (window.opener) {
            window.opener.postMessage({ type: 'spacewalk-ready' }, '*');
        }

        window.addEventListener('message', async (event) => {
            const { data } = event;
            if (data?.type !== 'spacewalk-load') return;

            // genome is optional (#160): a CNDB header names no assembly, so the caller may.
            const { bytes, filename, genome } = data;
            if (!(bytes instanceof Uint8Array) || typeof filename !== 'string' || (genome !== undefined && typeof genome !== 'string')) {
                console.warn('spacewalk-load: invalid payload, expected { bytes: Uint8Array, filename: string, genome?: string }');
                return;
            }

            const file = new File([bytes], filename);
            try {
                await this.loadFreshEnsemble(file, '0', undefined, genome);
            } catch (error) {
                console.error('Failed to load file from postMessage:', error)
                hideGlobalSpinner()
            }
        });
    }

    initializeDragAndDrop(container) {

        container.addEventListener('dragover', (e) => {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'copy'
            container.classList.add('sw-drag-over')
        })

        container.addEventListener('dragleave', (e) => {
            e.preventDefault()
            container.classList.remove('sw-drag-over')
        })

        container.addEventListener('drop', async (e) => {
            e.preventDefault()
            container.classList.remove('sw-drag-over')

            const file = e.dataTransfer.files[0]
            if (!file) return

            const extension = file.name.split('.').pop().toLowerCase()
            if (extension !== 'sw' && extension !== 'cndb') {
                console.warn(`Drag-and-drop: unsupported file type ".${extension}", expected ".sw" or ".cndb"`)
                return
            }

            try {
                await this.loadFreshEnsemble(file, '0', undefined)
            } catch (error) {
                console.error('Failed to load dropped file:', error)
                hideGlobalSpinner()
            }
        })
    }
}

// The settings dropdown's "Load companions automatically" checkbox (full app only).
function initializeLoadCompanionsAutomaticallyCheckbox(setting) {
    const input = document.getElementById('spacewalk_load_companions_automatically');
    input.checked = setting.get();
    input.addEventListener('change', e => {
        e.stopPropagation();
        setting.set(input.checked);
    });
    setting.subscribe(on => { input.checked = on; });
}

export default App
