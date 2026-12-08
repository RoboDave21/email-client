'use strict';

// Ausfuehren mit: node test/notification-text.test.js
// Deckt die Faelle ab, die in langen Threads bisher den falschen Text lieferten.

const assert = require('assert');
const { extractNewestMessage, truncateForToast, trackThread, describeFollowUp } = require('../notification-text');
const { classifyUrl } = require('../link-policy');

const LANGER_ABSATZ =
    'Kannst du mir deutsche Autoren empfehlen, von denen ich von ihrem Schreibstil viel lernen kann. ' +
    'Ich möchte besser im Schreiben werden.';

const tests = [];
function test(name, fn) { tests.push([name, fn]); }

// --- Der Fall aus dem Screenshot -------------------------------------------

test('einzeiliges Snippet: Zitatverlauf wird abgeschnitten', () => {
    // Gmail-Snippets sind immer einzeilig, die Umbrueche der Mail fehlen.
    const snippet =
        '17 Das ist jetzt die neuerste Nachricht ' + LANGER_ABSATZ + ' ' +
        'Am Mo., 10. Aug. 2026 um 13:33 Uhr schrieb Max Mustermann <max.mustermann@example.com>: ' +
        '16 Das ist jetzt die neuerste Nachricht ' + LANGER_ABSATZ;

    const result = extractNewestMessage(snippet, 'Autor', 'Max Mustermann');

    assert.ok(result.startsWith('17 Das ist jetzt die neuerste Nachricht'), result);
    assert.ok(!result.includes('16 Das ist'), result);
    assert.ok(!result.includes('schrieb Max Mustermann'), result);
});

test('kurze Nachricht: nur der eigene Text bleibt uebrig', () => {
    const snippet =
        '13 Das ist jetzt die neuerste Nachricht ' +
        'Am Mo., 10. Aug. 2026 um 13:24 Uhr schrieb Max Mustermann <max.mustermann@example.com>: ' +
        LANGER_ABSATZ;

    assert.strictEqual(
        extractNewestMessage(snippet, 'Autor', 'Max Mustermann'),
        '13 Das ist jetzt die neuerste Nachricht'
    );
});

test('zweite Zitat-Schreibweise "Name <mail> schrieb am ...:"', () => {
    const snippet =
        '11 Das ist jetzt die neuerste Nachricht ' +
        'Max Mustermann <max.mustermann@example.com> schrieb am Mo., 10. Aug. 2026, 13:09: ' +
        LANGER_ABSATZ;

    assert.strictEqual(
        extractNewestMessage(snippet, 'Autor', 'Max Mustermann'),
        '11 Das ist jetzt die neuerste Nachricht'
    );
});

test('englische Zitat-Schreibweise', () => {
    const snippet =
        'Quick answer, thanks! On Mon, Aug 10, 2026 at 1:33 PM Max Mustermann <max.mustermann@example.com> wrote: ' +
        LANGER_ABSATZ;

    assert.strictEqual(
        extractNewestMessage(snippet, 'Autor', 'Max Mustermann'),
        'Quick answer, thanks!'
    );
});

// --- Weitere Quellen und Formate -------------------------------------------

test('mehrzeiliger Rohtext funktioniert weiterhin', () => {
    const body = [
        '17 Das ist jetzt die neuerste Nachricht',
        '',
        'Am Mo., 10. Aug. 2026 um 13:33 Uhr schrieb Max Mustermann <max.mustermann@example.com>:',
        '> ' + LANGER_ABSATZ
    ].join('\r\n');

    assert.strictEqual(
        extractNewestMessage(body, 'Autor', 'Max Mustermann'),
        '17 Das ist jetzt die neuerste Nachricht'
    );
});

test('vorangestellter Betreff wird entfernt', () => {
    assert.strictEqual(
        extractNewestMessage('Autor - 17 Das ist jetzt die neuerste Nachricht', 'Autor', 'Max Mustermann'),
        '17 Das ist jetzt die neuerste Nachricht'
    );
});

test('fuehrender Gedankenstrich des Listen-Snippets faellt weg', () => {
    assert.strictEqual(
        extractNewestMessage(' - 17 Das ist jetzt die neuerste Nachricht', 'Autor', 'Max Mustermann'),
        '17 Das ist jetzt die neuerste Nachricht'
    );
});

test('HTML-Entities werden dekodiert', () => {
    assert.strictEqual(
        extractNewestMessage('Peter &amp; Paul haben&#39;s geschafft', 'Autor', 'Max Mustermann'),
        "Peter & Paul haben's geschafft"
    );
});

test('Fliesstext mit "am" wird nicht abgeschnitten', () => {
    const body = 'Ich habe dir am Montag geschrieben, meld dich bitte bei mir.';
    assert.strictEqual(extractNewestMessage(body, 'Autor', 'Max Mustermann'), body);
});

test('nachgestellter Absendername wird entfernt', () => {
    assert.strictEqual(
        extractNewestMessage('17 Das ist die neueste Nachricht Max Mustermann', 'Autor', 'Max Mustermann'),
        '17 Das ist die neueste Nachricht'
    );
});

test('leere Eingaben liefern einen leeren String', () => {
    assert.strictEqual(extractNewestMessage('', 'Autor', 'Max Mustermann'), '');
    assert.strictEqual(extractNewestMessage(undefined, 'Autor', 'Max Mustermann'), '');
    assert.strictEqual(extractNewestMessage(null, 'Autor', 'Max Mustermann'), '');
});

// --- Toast-Kuerzung ---------------------------------------------------------

test('Kuerzung schneidet an der Wortgrenze', () => {
    const result = truncateForToast('17 Das ist jetzt die neuerste Nachricht ' + LANGER_ABSATZ, 80);
    assert.ok(result.length <= 81, result);
    assert.ok(result.endsWith('…'), result);
    assert.ok(!/\s…$/.test(result), result);
    assert.ok('17 Das ist jetzt die neuerste Nachricht Kannst du mir deutsche Autoren empfehlen,'.startsWith(result.slice(0, -1)), result);
});

test('kurzer Text wird nicht angefasst', () => {
    assert.strictEqual(truncateForToast('Kurz', 80), 'Kurz');
    assert.strictEqual(truncateForToast('', 80), '');
});

// --- Folge-Nachrichten in ungelesenen Threads --------------------------------

const SNIPPET_1 = ' - 1 - Ich werde jetzt mal eine längere Nachricht schreiben';
const SNIPPET_4 = ' - 4 - Ich werde jetzt mal eine längere Nachricht schreiben';

test('erste Benachrichtigung eines Threads gilt als frisch', () => {
    const history = new Map();
    const result = trackThread(history, 'max.mustermann@example.com', 'Test - 13', SNIPPET_1);

    assert.strictEqual(result.isFollowUp, false);
    assert.strictEqual(result.newMessages, 1);
});

test('unveraendertes Snippet wird als Folge-Nachricht erkannt und gezaehlt', () => {
    const history = new Map();
    const args = ['max.mustermann@example.com', 'Test - 13', SNIPPET_1];

    assert.strictEqual(trackThread(history, ...args).newMessages, 1);

    const second = trackThread(history, ...args);
    assert.strictEqual(second.isFollowUp, true);
    assert.strictEqual(second.newMessages, 2);

    const third = trackThread(history, ...args);
    assert.strictEqual(third.isFollowUp, true);
    assert.strictEqual(third.newMessages, 3);
    assert.strictEqual(describeFollowUp(third.newMessages), '3. neue Nachricht in diesem Thread');
});

test('nach dem Lesen aendert sich das Snippet und der Text kommt zurueck', () => {
    const history = new Map();
    const thread = ['max.mustermann@example.com', 'Test - 13'];

    trackThread(history, ...thread, SNIPPET_1);
    trackThread(history, ...thread, SNIPPET_1);

    const afterRead = trackThread(history, ...thread, SNIPPET_4);
    assert.strictEqual(afterRead.isFollowUp, false);
    assert.strictEqual(afterRead.newMessages, 1);
});

test('verschiedene Threads zaehlen unabhaengig voneinander', () => {
    const history = new Map();

    trackThread(history, 'a@b.de', 'Thread A', SNIPPET_1);
    trackThread(history, 'a@b.de', 'Thread A', SNIPPET_1);
    const other = trackThread(history, 'a@b.de', 'Thread B', SNIPPET_1);

    assert.strictEqual(other.isFollowUp, false);
    assert.strictEqual(other.newMessages, 1);
});

test('ohne Snippet wird nie als Folge-Nachricht behandelt', () => {
    const history = new Map();

    trackThread(history, 'a@b.de', 'Thread A', '');
    const second = trackThread(history, 'a@b.de', 'Thread A', '');

    assert.strictEqual(second.isFollowUp, false);
});

test('die Thread-Historie waechst nicht unbegrenzt', () => {
    const history = new Map();
    for (let i = 0; i < 200; i++) {
        trackThread(history, 'a@b.de', 'Thread ' + i, SNIPPET_1);
    }
    assert.ok(history.size <= 50, 'Historie hat ' + history.size + ' Eintraege');
});

// --- Linkverhalten ----------------------------------------------------------

test('Gmail und die Anmeldung bleiben in der App', () => {
    assert.strictEqual(classifyUrl('https://mail.google.com/mail/u/0/#inbox').action, 'intern');
    assert.strictEqual(classifyUrl('https://accounts.google.com/signin').action, 'intern');
    assert.strictEqual(classifyUrl('https://mail-attachment.googleusercontent.com/attachment/u/0/').action, 'intern');
});

test('fremde Ziele gehen an den Standardbrowser', () => {
    const result = classifyUrl('https://example.com/artikel');
    assert.strictEqual(result.action, 'extern');
    assert.strictEqual(result.url, 'https://example.com/artikel');
    assert.strictEqual(classifyUrl('mailto:jemand@example.com').action, 'extern');
});

test('Gmails Weiterleiter wird ausgepackt', () => {
    // So sieht ein Link aus einer E-Mail in Gmail tatsächlich aus.
    const result = classifyUrl('https://www.google.com/url?q=https%3A%2F%2Fexample.com%2Fartikel&source=gmail&ust=123');
    assert.strictEqual(result.action, 'extern');
    assert.strictEqual(result.url, 'https://example.com/artikel');
});

test('verschachtelte Weiterleiter laufen nicht endlos', () => {
    let url = 'https://example.com/ziel';
    for (let i = 0; i < 6; i++) {
        url = 'https://www.google.com/url?q=' + encodeURIComponent(url);
    }
    // Nach der Tiefenbegrenzung bleibt es beim Google-Weiterleiter - Hauptsache,
    // es terminiert und landet nicht versehentlich in der App.
    assert.strictEqual(classifyUrl(url).action, 'intern');
});

test('gefaehrliche Schemata werden geblockt', () => {
    assert.strictEqual(classifyUrl('javascript:alert(1)').action, 'block');
    assert.strictEqual(classifyUrl('file:///C:/Windows/System32/cmd.exe').action, 'block');
    assert.strictEqual(classifyUrl('data:text/html,<script>alert(1)</script>').action, 'block');
    assert.strictEqual(classifyUrl('nicht-mal-eine-url').action, 'block');
    assert.strictEqual(classifyUrl('').action, 'block');
});

test('aehnlich aussehende Fremddomains gelten nicht als intern', () => {
    assert.strictEqual(classifyUrl('https://mail.google.com.angreifer.de/').action, 'extern');
    assert.strictEqual(classifyUrl('https://notgoogle.com/').action, 'extern');
});

// --- Runner -----------------------------------------------------------------

let failed = 0;
for (const [name, fn] of tests) {
    try {
        fn();
        console.log('  ok   ' + name);
    } catch (error) {
        failed++;
        console.log('  FAIL ' + name);
        console.log('       ' + error.message);
    }
}

console.log('\n' + (tests.length - failed) + '/' + tests.length + ' Tests bestanden');
process.exit(failed === 0 ? 0 : 1);
