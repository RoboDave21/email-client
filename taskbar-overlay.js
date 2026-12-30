'use strict';

// Zahlensymbol in der Taskleiste. Electrons setOverlayIcon rechnet jedes Bild auf
// 16 x 16 Pixel herunter, Windows vergroessert es auf hochaufloesenden Bildschirmen
// wieder, und die Zahl wird unscharf. Deshalb geht das Bild hier in voller Groesse
// direkt an Windows. Klappt das nicht, bleibt Electrons Weg.

const { nativeImage, screen } = require('electron');

const S_OK = 0;
const CLSCTX_INPROC_SERVER = 1;
const ICON_VERSION = 0x00030000;
// Reihenfolge der Methoden in ITaskbarList3 (shobjidl_core.h)
const RELEASE = 2;
const HR_INIT = 3;
const SET_OVERLAY_ICON = 18;

function guid(text) {
    const bytes = Buffer.from(text.replace(/-/g, ''), 'hex');
    bytes.subarray(0, 4).reverse();
    bytes.subarray(4, 6).reverse();
    bytes.subarray(6, 8).reverse();
    return bytes;
}
const CLSID_TASKBAR_LIST = guid('56fdf344-fd6d-11d0-958a-006097c9a090');
const IID_TASKBAR_LIST_3 = guid('ea1afb91-9e28-4b86-90e9-9e9f8a5eefaf');

let api;
function loadApi() {
    if (api !== undefined) return api;
    try {
        const koffi = require('koffi');
        const ole32 = koffi.load('ole32.dll');
        const user32 = koffi.load('user32.dll');
        const release = koffi.proto('uint32_t __stdcall TaskbarRelease(void *self)');
        const hrInit = koffi.proto('int32_t __stdcall TaskbarHrInit(void *self)');
        const setIcon = koffi.proto('int32_t __stdcall TaskbarSetOverlayIcon(void *self, uintptr_t hwnd, void *icon, str16 text)');
        const method = (self, index) => koffi.decode(koffi.decode(self, 'void *'), index * 8, 'void *');
        api = {
            create: ole32.func('int32_t __stdcall CoCreateInstance(void *clsid, void *outer, uint32_t context, void *iid, _Out_ void **out)'),
            iconFromPng: user32.func('void * __stdcall CreateIconFromResourceEx(void *bits, uint32_t size, int isIcon, uint32_t version, int width, int height, uint32_t flags)'),
            destroyIcon: user32.func('int __stdcall DestroyIcon(void *icon)'),
            release: self => koffi.call(method(self, RELEASE), release, self),
            hrInit: self => koffi.call(method(self, HR_INIT), hrInit, self),
            setIcon: (self, hwnd, icon, text) => koffi.call(method(self, SET_OVERLAY_ICON), setIcon, self, hwnd, icon, text)
        };
    } catch (error) {
        console.warn('[taskleiste] direkter Weg nicht verfügbar:', error.message);
        api = null;
    }
    return api;
}

function setNative(win, image, text) {
    const windows = loadApi();
    if (!windows) return false;
    let icon = null;
    let taskbar = null;
    try {
        if (image) {
            const { width, height } = image.getSize();
            const png = image.toPNG();
            icon = windows.iconFromPng(png, png.length, 1, ICON_VERSION, width, height, 0);
            if (!icon) return false;
        }
        const out = [null];
        if (windows.create(CLSID_TASKBAR_LIST, null, CLSCTX_INPROC_SERVER, IID_TASKBAR_LIST_3, out) !== S_OK) return false;
        taskbar = out[0];
        return windows.hrInit(taskbar) === S_OK
            && windows.setIcon(taskbar, win.getNativeWindowHandle().readBigUInt64LE(), icon, text) === S_OK;
    } catch (error) {
        console.warn('[taskleiste] direkter Weg fehlgeschlagen:', error.message);
        return false;
    } finally {
        if (taskbar) windows.release(taskbar);
        if (icon) windows.destroyIcon(icon); // Windows hat eine eigene Kopie
    }
}

/** Kantenlaenge, in der Windows das Symbol anzeigt: 16 Pixel mal Skalierung. */
function overlaySize() {
    return Math.round(16 * Math.max(1, ...screen.getAllDisplays().map(d => d.scaleFactor)));
}

/** Setzt das Symbol (Daten-URL eines PNG) oder entfernt es. Liefert true beim direkten Weg. */
function setOverlay(win, dataUrl, text) {
    const image = dataUrl ? nativeImage.createFromDataURL(dataUrl) : null;
    if (setNative(win, image, text)) return true;
    win.setOverlayIcon(image, text);
    return false;
}

module.exports = { setOverlay, overlaySize, isNativeAvailable: () => Boolean(loadApi()) };
