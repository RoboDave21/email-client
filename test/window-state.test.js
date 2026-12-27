'use strict';

const assert = require('assert');
const { resolveWindowState } = require('../window-state');

// Aufbau wie am echten Arbeitsplatz: Bildschirm 1 links, Hauptbildschirm rechts.
const LINKS = { bounds: { x: -2560, y: 0, width: 2560, height: 1440 }, workArea: { x: -2560, y: 0, width: 2560, height: 1392 } };
const HAUPT = { bounds: { x: 0, y: 0, width: 2560, height: 1440 }, workArea: { x: 0, y: 0, width: 2560, height: 1392 } };
const BEIDE = [HAUPT, LINKS];
const STANDARD = { width: 1200, height: 800 };

const tests = {
    'ohne gespeicherten Zustand gilt die Standardgroesse': () => {
        assert.deepStrictEqual(resolveWindowState(null, BEIDE), { options: STANDARD, maximized: false, displayMissing: false });
    },
    'maximiert auf dem linken Bildschirm kommt dort wieder': () => {
        const bounds = { x: -2000, y: 200, width: 1200, height: 800 };
        assert.deepStrictEqual(resolveWindowState({ bounds, maximized: true, display: LINKS.bounds }, BEIDE),
            { options: bounds, maximized: true, displayMissing: false });
    },
    'Normalgroesse vom falschen Bildschirm wird auf den richtigen geholt': () => {
        const r = resolveWindowState({ bounds: { x: 600, y: 200, width: 1200, height: 800 }, maximized: true, display: LINKS.bounds }, BEIDE);
        assert.deepStrictEqual(r.options, { x: -1200, y: 200, width: 1200, height: 800 });
    },
    'fehlender Bildschirm faellt sichtbar auf den Hauptbildschirm zurueck': () => {
        const r = resolveWindowState({ bounds: { x: -2000, y: 200, width: 1200, height: 800 }, maximized: true, display: LINKS.bounds }, [HAUPT]);
        assert.deepStrictEqual(r, { options: STANDARD, maximized: true, displayMissing: true });
    },
    'zu grosses Fenster wird auf die Arbeitsflaeche begrenzt': () => {
        const r = resolveWindowState({ bounds: { x: -3000, y: -50, width: 9000, height: 9000 }, maximized: false, display: LINKS.bounds }, BEIDE);
        assert.deepStrictEqual(r.options, LINKS.workArea);
    },
    'beschaedigte Werte werden ignoriert': () => {
        for (const kaputt of [{}, { bounds: { x: 'a' } }, { bounds: LINKS.bounds }, 5]) {
            assert.deepStrictEqual(resolveWindowState(kaputt, BEIDE).options, STANDARD);
        }
    }
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
    try {
        run();
        console.log('  ok   ' + name);
    } catch (error) {
        failed++;
        console.log('  FAIL ' + name + '\n' + error.message);
    }
}
console.log(`\n${Object.keys(tests).length - failed}/${Object.keys(tests).length} Tests bestanden`);
process.exit(failed ? 1 : 0);
