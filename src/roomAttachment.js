import * as THREE from 'three'
import { attachRemote } from '@aidenlab/spacewalk-remote'
import { isSamePlace } from '@aidenlab/spacewalk-remote/protocol'
import BallAndStick from './ballAndStick.js'
import GUIManager from './guiManager.js'
import Ribbon from './ribbon.js'
import { restoreSpacewalkSession } from './spacewalkSessionRestore.js'
import { withSpinner } from './utils/utils.js'

const RENDER_STYLE_ON_PAGE = {
    'ball-and-stick': BallAndStick.renderStyle,
    'ribbon': Ribbon.renderStyle,
}

const RENDER_STYLE_IN_ROOM = {
    [ BallAndStick.renderStyle ]: 'ball-and-stick',
    [ Ribbon.renderStyle ]: 'ribbon',
}

// OrbitControls' damping carries the camera on after the pointer lifts: a gesture
// is over once the camera has been still this long. Damping fires changes long after
// they stop showing, so a step under this fraction of the distance to the target is still.
const CAMERA_SETTLE_MS = 200
const CAMERA_STILL_FRACTION = 1e-4

/**
 * Attach a viewer to its Room (spacewalk-mcp ADR 0001): the page shows what the Room
 * broadcasts and proposes what is changed by hand. The Room is also the viewer-settings
 * store (ADR 0002). The ruler's anchor and which overlays are open stay with the window.
 *
 * The camera is the exception (ADR 0005): the rig owns the camera pose, and nothing here
 * keeps a copy. Anyone who needs it asks, and is answered with a reading of the rig.
 *
 * Track coloring, in the structure appearance, names a track file the page reads itself
 * (spacewalk ADR 0001; trackColoring.js). The Room clears it when a color ramp is picked,
 * so a ramp picked here goes out as any appearance change does.
 *
 * The highlight is relayed, never kept (ADR 0006): every change to the page's own goes
 * out with the place shown, and another Viewer's is drawn as the controller's remote
 * selection, which a person's own outranks on their own screen.
 *
 * Every state is drawn, the same version again on a resync, so drawing changes only
 * what differs from what the page shows; that leaves a hand change's echo with nothing
 * to do, and puts back a hand change the Room did not take.
 *
 * @param {Viewer} viewer - from assembleViewer
 * @param {object} options
 * @param {string} options.server - the spacewalk-mcp Worker, an http(s) URL
 * @param {string} options.room - the Room id, from the Room link
 * @param {function} [options.onStatus] - told how the connection stands (attachRemote's Status)
 * @param {function} [options.createSocket] - defaults to the platform WebSocket
 * @returns {Remote} attachRemote's handle
 */
function attachViewerToRoom(viewer, { server, room, onStatus, createSocket }) {

    const { ensembleManager, sceneManager, ensembleIngestionController, traceSelector, cameraLightingRig, viewerSettings, trackColoring } = viewer
    const { highlightController } = sceneManager

    // The page's place in the ensemble, in the Room's terms. The render style and
    // appearance are read from the scene.
    const shown = { url: undefined, groupKey: null, traceKey: '0', renderStyle: undefined }

    // What the scene's appearance was when last in step with the Room; a hand change is the difference.
    let appearanceInStep = sceneManager.structureAppearance

    let cameraGesture = false

    // The version of the latest load acted on: a resync of it must not move the camera again.
    let actedOnLoadVersion = null

    // The connection has just opened: once drawn, the page wants the holder's pose.
    let isNewConnection = false

    // The group the ensemble shown opened when a load named none, once the page has opened it.
    let defaultGroupKey = null

    // The place in an ensemble that would not load. The Room keeps naming it; fetching
    // it again for every later version would not help, and it is reported once.
    let failedPlace = null

    const isPointCloud = () => true === ensembleManager.datasource?.isPointCloud

    // What the page learned of the ensemble it shows, for the Room (spacewalk-mcp ADR 0007):
    // its kind, the current ensemble group, and every group key it holds. Nothing, while the
    // page cannot show the place the Room names.
    function learned() {
        const datasource = ensembleManager.datasource
        if (failedPlace || !datasource) return { kind: null, groupKey: null, groupKeys: null }
        return {
            kind: isPointCloud() ? 'point-cloud' : 'trace',
            groupKey: datasource.currentEnsembleGroupKey ?? null,
            // A copy: the group menu sorts the datasource's list in place.
            groupKeys: datasource.ensembleGroupKeys ? [ ...datasource.ensembleGroupKeys ] : null,
        }
    }

    // Resolves to whether the structure was rebuilt, which frames it.
    async function drawEnsemble({ url, groupKey, traceKey }, renderStyle, structureAppearance) {

        const key = traceKey ?? '0'

        // The Room names no group until a Viewer reports the default it opened: that group, once known.
        const wanted = null === groupKey && url === shown.url ? defaultGroupKey : groupKey

        // A group not yet known, or a group and trace at once, is a load as much as a new ensemble is.
        const isGroupChange = wanted !== shown.groupKey
        if (url !== shown.url || (isGroupChange && (null === wanted || null !== traceKey))) {
            await withSpinner(() => restoreSpacewalkSession(viewer, {
                url,
                traceKey: key,
                ensembleGroupKey: wanted ?? undefined,
                renderStyle: RENDER_STYLE_ON_PAGE[ renderStyle ],
                structureAppearance,
            }))
        } else if (isGroupChange) {
            await ensembleIngestionController.ingestEnsembleGroup(wanted)
        } else if (key !== shown.traceKey) {
            await traceSelector.selectTrace(parseInt(key, 10))
        } else {
            return false
        }

        // The group opened, named: for a load that named none, the datasource's default (ADR 0007).
        const opened = ensembleManager.datasource?.currentEnsembleGroupKey ?? wanted
        if (url !== shown.url) defaultGroupKey = null
        if (null === wanted) defaultGroupKey = opened
        Object.assign(shown, { url, groupKey: opened, traceKey: key })
        // Another Viewer's highlight belonged to the trace that was shown. The pointer's next move brings the new one's.
        highlightController.clearRemote()
        return true
    }

    // The draw goes on without the ensemble: what else the state says can still be shown.
    // Resolves to whether the structure was rebuilt, and why it could not be, if so.
    async function tryDrawEnsemble(ensemble, renderStyle, structureAppearance) {

        const place = ensemble && { url: ensemble.url, groupKey: ensemble.groupKey, traceKey: ensemble.traceKey }

        if (failedPlace && isSame(place, failedPlace)) return { didRebuild: false }
        failedPlace = null

        if (!ensemble) return { didRebuild: false }

        try {
            return { didRebuild: await drawEnsemble(ensemble, renderStyle, structureAppearance) }
        } catch (error) {
            failedPlace = place
            // A draw that throws may have left the datasource part-way to the other place: what
            // the page shows is no longer known, so the next place is loaded whole.
            shown.url = undefined
            return { didRebuild: false, failure: error.message }
        }
    }

    function drawRenderStyle(renderStyle, didRebuild) {

        const before = shown.renderStyle
        shown.renderStyle = renderStyle

        if (isPointCloud()) {
            // Until the Room knows the kind it cannot refuse this; the Viewer says so instead.
            const isNewChoice = !didRebuild && undefined !== before && renderStyle !== before
            return isNewChoice ? 'The ensemble is a point cloud, which is always drawn as a point cloud.' : undefined
        }

        const style = RENDER_STYLE_ON_PAGE[ renderStyle ]
        GUIManager.updateRenderStyleWidgetState(style)
        if (style !== sceneManager.renderStyle) {
            sceneManager.configureRenderStyle(style)
        }
        return undefined
    }

    // A load replaces the view: the session's pose, or else the framing, which a load
    // that rebuilt has already done. A person's own drag wins.
    function drawLoad(loaded, didRebuild) {

        if (null === loaded || loaded.version === actedOnLoadVersion) return
        actedOnLoadVersion = loaded.version

        if (cameraGesture) return

        if (loaded.camera) {
            applyPose(cameraLightingRig, loaded.camera)
        } else if (!didRebuild) {
            cameraLightingRig.resetCamera?.()
        }
    }

    function placeShown() {
        if (undefined === shown.url) return null
        const { url, groupKey, traceKey } = shown
        return { url, groupKey, traceKey }
    }

    // The rig's pose now and where it is. Never kept: every call reads the rig.
    function readCamera() {
        const place = placeShown()
        return place && { place, camera: poseOf(cameraLightingRig) }
    }

    async function draw({ ensemble, renderStyle, structureAppearance, viewerSettings: settings }, version, loaded) {

        if (!isSame(settings, viewerSettings.get())) {
            viewerSettings.receive(settings)
        }

        const { didRebuild, failure: ensembleFailure } = await tryDrawEnsemble(ensemble, renderStyle, structureAppearance)

        sceneManager.applyStructureAppearance(structureAppearance)
        GUIManager.updateStructureAppearanceWidgetState(structureAppearance)
        appearanceInStep = sceneManager.structureAppearance

        const renderStyleFailure = drawRenderStyle(renderStyle, didRebuild)

        // Colored again for each ensemble group; skipped while the page can't show the ensemble the
        // Room names. A state from before track coloring has none.
        const trackColoringFailure = null === failedPlace ? await trackColoring.draw(structureAppearance.trackColoring ?? null) : undefined

        // A load that failed keeps its pose in the Room, for a Viewer that can draw it. A
        // resync of the failure reports nothing new, but the page still doesn't show that place.
        if (null === failedPlace) drawLoad(loaded, didRebuild)

        // Having framed, or just come back, follow the holder if another holds the camera.
        if (isNewConnection || didRebuild) remote.wantCamera()
        isNewConnection = false

        const failure = ensembleFailure ?? renderStyleFailure ?? trackColoringFailure

        return undefined === failure ? learned() : { ...learned(), failure }
    }

    const remote = attachRemote({
        url: roomSocketURL(server),
        room,
        draw,
        camera: {
            read: readCamera,
            follow({ place, camera }) {
                // A pose for any other place would look at where that trace is, not this one.
                if (cameraGesture || !isSamePlace(place, shown)) return
                if (!isSame(camera, poseOf(cameraLightingRig))) applyPose(cameraLightingRig, camera)
            },
            reset() {
                if (!cameraGesture) cameraLightingRig.resetCamera?.()
            },
        },
        highlight: {
            follow({ place, selection }) {
                // A selection in any other place points at beads this page is not showing.
                // An empty selection clears it.
                if (undefined !== shown.url && isSamePlace(place, shown)) highlightController.setRemote(selection)
            },
        },
        createSocket,
        onStatus: status => {
            if ('open' === status.type) isNewConnection = true
            onStatus?.(status)
        },
    })

    // Only the page's own highlight goes out, so another Viewer's is never sent back.
    highlightController.onLocalChange(selection => {
        const place = placeShown()
        if (place) remote.highlighted(place, selection)
    })

    viewerSettings.useStore({
        load: () => null,
        save: (values, patch) => remote.propose({ type: 'set-viewer-settings', patch }),
    })

    viewer.onHandChange = change => {
        switch (change.type) {

            case 'trace':
                shown.traceKey = String(change.index)
                remote.propose({ type: 'select-trace', key: shown.traceKey })
                highlightController.clearRemote()
                // Every trace gets its own framing, which the step has just done. A gesture
                // still settling belongs to the last trace.
                cameraGestures.abandon()
                break

            case 'render-style':
                shown.renderStyle = RENDER_STYLE_IN_ROOM[ change.style ]
                remote.propose({ type: 'set-render-style', style: shown.renderStyle })
                break

            case 'structure-appearance': {
                const current = sceneManager.structureAppearance
                const patch = changedFields(appearanceInStep, current)
                appearanceInStep = current
                if (Object.keys(patch).length > 0) {
                    remote.propose({ type: 'set-structure-appearance', patch })
                }
                break
            }

            case 'camera-reset':
                remote.resetCamera()
                // A reset sends no pose: a gesture still settling must not release the framing.
                cameraGestures.abandon()
                break
        }
    }

    const cameraGestures = followCameraGestures(cameraLightingRig, {
        began: () => {
            cameraGesture = true
            remote.tookCamera()
        },
        abandoned: () => { cameraGesture = false },
        // Sent even if the camera did not move: poses were ignored during the gesture, and
        // everyone ends on the last release.
        ended: () => {
            cameraGesture = false
            const pose = readCamera()
            if (pose) remote.releasedCamera(pose)
        },
    })

    return remote
}

// began() when a person takes hold of the camera; ended() when they have let go and
// it has stopped. Changes made outside a gesture are the page's own. abandon()
// drops a gesture still settling: abandoned() is told, and ended() never is.
function followCameraGestures(rig, { began, ended, abandoned }) {

    let inGesture = false
    let released = false
    let timer
    const lastPosition = new THREE.Vector3()

    const settleAfterRelease = () => {
        clearTimeout(timer)
        timer = setTimeout(() => {
            inGesture = released = false
            ended()
        }, CAMERA_SETTLE_MS)
    }

    rig.addEventListener('start', () => {
        clearTimeout(timer)
        inGesture = true
        released = false
        began()
    })

    rig.addEventListener('change', () => {
        if (!inGesture || !released) return
        const { position } = rig.object
        const isStill = position.distanceTo(lastPosition) <= CAMERA_STILL_FRACTION * position.distanceTo(rig.target)
        lastPosition.copy(position)
        if (!isStill) settleAfterRelease()
    })

    rig.addEventListener('end', () => {
        released = true
        lastPosition.copy(rig.object.position)
        if (inGesture) settleAfterRelease()
    })

    return {
        abandon() {
            if (!inGesture) return
            clearTimeout(timer)
            inGesture = released = false
            abandoned()
        },
    }
}

function roomSocketURL(server) {
    const url = new URL('/ws', server)
    url.protocol = 'https:' === url.protocol ? 'wss:' : 'ws:'
    return url.toString()
}

function poseOf({ object: { position }, target }) {
    return {
        position: { x: position.x, y: position.y, z: position.z },
        target: { x: target.x, y: target.y, z: target.z },
    }
}

function applyPose(rig, { position, target }) {
    rig.setPose(new THREE.Vector3(position.x, position.y, position.z), new THREE.Vector3(target.x, target.y, target.z))
}

// Field by field: the Room's records and the page's list their fields in different orders.
function isSame(a, b) {
    if ('object' !== typeof a || 'object' !== typeof b || null === a || null === b) return a === b
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every(key => isSame(a[ key ], b[ key ]))
}

function changedFields(before, after) {
    return Object.fromEntries(Object.entries(after).filter(([ key, value ]) => value !== before[ key ]))
}

export { attachViewerToRoom }
