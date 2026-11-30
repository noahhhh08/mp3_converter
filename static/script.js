/* ==========================================
   HYRULE AUDIO CONVERTER
   JavaScript V3
   ========================================== */

const $ = id => document.getElementById(id);


/* ==========================================
   LOKALE SPEICHERUNG
   ========================================== */

function read(key, fallback) {
    try {
        return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
        return fallback;
    }
}

function save(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {}
}

let journal = [],
    seeds = 0,
    blobUrl = null,
    user = null,
    active = null;

const KEY = 'hyruleV6Profiles';

let profiles = read(KEY, []);

if (!Array.isArray(profiles)) profiles = [];

const spots = ['hero', 'journal', 'footer'];

function persist() {
    localStorage.setItem(KEY, JSON.stringify(profiles));
}

function current() {
    return profiles.find(p => p.id === active);
}

function update() {
    const p = current();

    if (!p) return;

    journal = p.journal;
    seeds = p.seeds;
    user = p.name;

    draw();

    $('profileName').textContent = 'Abenteurer: ' + user;

    document.querySelectorAll('.secret').forEach(b => {
        b.hidden = p.discoveries.includes(b.dataset.spot);
    });
}

async function api(path) {
    const r = await fetch('/api/' + path, {
        cache: 'no-store'
    });

    const d = await r.json().catch(() => ({
        error: 'Serverfehler: HTTP ' + r.status
    }));

    if (!r.ok) throw Error(d.error);

    return d;
}

function draw() {

    $('count').textContent = seeds;

    $('history').replaceChildren(
        ...journal.map(i => {
            const li = document.createElement('li');

            li.textContent =
                `${i.title} · ${i.quality} kbps · ${i.date.slice(0, 10)}`;

            return li;
        })
    );

    const ranks = [
        [0, 'Reisender'],
        [1, 'Schrein-Entdecker'],
        [5, 'Krog-Freund'],
        [10, 'Abenteurer von Hyrule'],
        [25, 'Meister der Klänge'],
        [50, 'Held von Hyrule'],
        [100, 'Legendärer Recke'],
        [900, 'Krog-Meister']
    ];

    $('rank').textContent =
        ranks.filter(r => seeds >= r[0]).pop()[1];

    $('achievements').textContent =
        ranks.slice(1).map(r =>
            (seeds >= r[0] ? '✓ ' : '◇ ') +
            r[0] + ' Samen'
        ).join(' · ');
}


/* ==========================================
   ABENTEUERPROFILE
   ========================================== */

function showProfiles() {

    $('profiles').replaceChildren();

    for (const p of profiles) {

        const b = document.createElement('button');

        b.type = 'button';

        b.textContent =
            p.name + ' · ' + p.seeds + ' Krog-Samen';

        b.onclick = () => selectProfile(p.id);

        $('profiles').append(b);
    }
}

function selectProfile(id) {

    active = id;

    update();

    mode = current().mode || 'night';

    theme();

    $('speech').hidden = true;

    $('sleep').textContent = 'Zzz';

    $('maronus').classList.remove('awake');

    $('gate').classList.add('opened');

    setTimeout(() => {

        $('gate').close();

        $('world').inert = false;

    }, 850);
}

function openGate() {

    $('world').inert = true;

    $('gate').classList.remove('opened');

    showProfiles();

    $('gate').showModal();
}

$('gate').addEventListener('cancel', e => {
    e.preventDefault();
});


/* ==========================================
   NEUES PROFIL ERSTELLEN
   ========================================== */

$('authForm').onsubmit = e => {

    e.preventDefault();

    const name = $('name').value.trim();

    if (!name) return;

    try {

        const p = {
            id: crypto.randomUUID(),
            name,
            seeds: 0,
            journal: [],
            discoveries: [],
            mode: 'night'
        };

        profiles.push(p);

        try {

            persist();

        } catch (e) {

            profiles.pop();

            throw e;
        }

        $('name').value = '';

        $('authStatus').textContent = '';

        selectProfile(p.id);

    } catch (e) {

        $('authStatus').textContent =
            'Speichern nicht möglich: ' + e.message;
    }
};


/* ==========================================
   PROFIL WECHSELN
   ========================================== */

$('logout').onclick = () => {

    if ($('go').disabled) return;

    active = null;

    $('download').hidden = true;

    if (blobUrl) {

        URL.revokeObjectURL(blobUrl);

        blobUrl = null;
    }

    openGate();
};


/* ==========================================
   ABENTEUERJOURNAL LÖSCHEN
   ========================================== */

$('clear').onclick = () => {

    if (confirm('Journal löschen?')) {

        current().journal = [];

        persist();

        update();
    }
};


/* ==========================================
   SPIELSTAND EXPORTIEREN
   ========================================== */

$('exportSave').onclick = () => {

    const url = URL.createObjectURL(
        new Blob(
            [JSON.stringify(current(), null, 2)],
            {
                type: 'application/json'
            }
        )
    );

    const a = document.createElement('a');

    a.href = url;

    a.download = 'hyrule-spielstand.json';

    a.click();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
};


/* ==========================================
   SPIELSTAND IMPORTIEREN
   ========================================== */

$('importSave').onclick = () => {

    if (!$('go').disabled) {

        $('saveFile').click();
    }
};

$('saveFile').onchange = async () => {

    try {

        const f = $('saveFile').files[0];

        if (!f) return;

        if (f.size > 1000000) {

            throw Error('Datei zu gross');
        }

        const p = JSON.parse(await f.text());

        if (
            typeof p.name !== 'string' ||
            !p.name.trim() ||
            !Number.isSafeInteger(p.seeds) ||
            p.seeds < 0 ||
            !Array.isArray(p.journal) ||
            !Array.isArray(p.discoveries)
        ) {

            throw Error('Ungültiger Spielstand');
        }

        const clean = {

            id: crypto.randomUUID(),

            name: p.name.trim().slice(0, 40),

            seeds: p.seeds,

            mode: ['night', 'day', 'blood'].includes(p.mode)
                ? p.mode
                : 'night',

            discoveries: [
                ...new Set(
                    p.discoveries.filter(x => spots.includes(x))
                )
            ],

            journal: p.journal.filter(x =>
                x &&
                typeof x.title === 'string' &&
                typeof x.date === 'string' &&
                ['128', '192', '320'].includes(String(x.quality))
            ).slice(0, 30).map(x => ({
                title: x.title.slice(0, 300),
                date: x.date.slice(0, 30),
                quality: String(x.quality)
            }))
        };

        profiles.push(clean);

        try {

            persist();

        } catch (e) {

            profiles.pop();

            throw e;
        }

        alert('Spielstand als neues Profil importiert.');

        $('logout').click();

    } catch (e) {

        alert(e.message);

    } finally {

        $('saveFile').value = '';
    }
};


/* ==========================================
   TAG-, NACHT- UND BLUTMOND-MODUS
   ========================================== */

const modes = ['night', 'day', 'blood'];

let mode = read('hyruleMode', 'night');

function theme() {

    document.body.classList.remove('day', 'blood');

    if (mode !== 'night') {

        document.body.classList.add(mode);
    }

    if (current()) {

        current().mode = mode;

        persist();
    }

    $('mode').textContent = '☾ ' + ({
        night: 'Nacht',
        day: 'Tag',
        blood: 'Blutmond'
    }[mode]);
}

theme();

$('mode').onclick = () => {

    mode = modes[
        (modes.indexOf(mode) + 1) % 3
    ];

    theme();
};


/* ==========================================
   MARONUS AUFWECKEN
   ========================================== */

$('wake').onclick = () => {

    $('maronus').classList.remove('awake');

    void $('maronus').offsetWidth;

    $('maronus').classList.add('awake');

    $('sleep').textContent = '!';

    $('speech').hidden = false;

    $('speech').textContent =
        `Ohh Hallo ${user}, du bist es! Sammel fleissig Krogsamen es gibt noch viele zu finden.`;
};


/* ==========================================
   VERSTECKTE KROGS
   ========================================== */

document.querySelectorAll('.secret').forEach(b => {

    b.onclick = () => {

        const p = current();

        if (
            !p ||
            p.discoveries.includes(b.dataset.spot)
        ) return;

        p.discoveries.push(b.dataset.spot);

        p.seeds++;

        persist();

        update();

        $('status').textContent =
            'Du hast einen Krog gefunden!';
    };
});

openGate();


/* ==========================================
   SHEIKAH-STEIN VIDEOVORSCHAU
   ========================================== */

let previewTimer;

$('url').addEventListener('input', () => {

    clearTimeout(previewTimer);

    $('preview').hidden = true;

    const url = normalizeYouTubeURL($('url').value);

    if (!url) return;

    previewTimer = setTimeout(async () => {

        const id = new URL(url).searchParams.get('v');

        $('thumb').src =
            'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';

        $('videoTitle').textContent =
            'Sheikah-Stein scannt …';

        $('duration').textContent = '';

        $('preview').hidden = false;

        try {

            const d = await api(
                'preview?url=' + encodeURIComponent(url)
            );

            if (
                normalizeYouTubeURL($('url').value) !== url
            ) return;

            $('videoTitle').textContent =
                d.title || 'Video';

            $('duration').textContent = d.duration
                ? Math.floor(d.duration / 60) +
                  ':' +
                  String(d.duration % 60).padStart(2, '0')
                : '';

        } catch (e) {

            $('videoTitle').textContent =
                'Vorschau eingeschränkt';
        }

    }, 650);
});


/* ==========================================
   YOUTUBE-LINK BEREINIGEN
   ========================================== */

function normalizeYouTubeURL(value) {

    try {

        const url = new URL(value.trim());

        let videoId = "";

        if (url.protocol !== "https:") {

            return null;
        }

        if (url.hostname === "youtu.be") {

            videoId = url.pathname.split("/")[1];

        } else if (
            [
                "youtube.com",
                "www.youtube.com",
                "m.youtube.com"
            ].includes(url.hostname)
        ) {

            if (url.pathname === "/watch") {

                videoId = url.searchParams.get("v");

            } else if (
                url.pathname.startsWith("/shorts/")
            ) {

                videoId = url.pathname.split("/")[2];
            }
        }

        if (
            !videoId ||
            !/^[A-Za-z0-9_-]{11}$/.test(videoId)
        ) {

            return null;
        }

        return "https://www.youtube.com/watch?v=" + videoId;

    } catch {

        return null;
    }
}


/* ==========================================
   SERVERVERBINDUNG ÜBERPRÜFEN
   ========================================== */

async function checkServer() {

    try {

        const response = await fetch("/api/health", {

            cache: "no-store"
        });

        if (!response.ok) {

            return false;
        }

        const data = await response.json();

        return data.status === "online";

    } catch {

        return false;
    }
}


/* ==========================================
   MP3-KONVERTIERUNG
   ========================================== */

$("form").onsubmit = async event => {

    event.preventDefault();

    const videoURL = normalizeYouTubeURL(
        $("url").value
    );

    const quality = document.querySelector(
        "input[name=quality]:checked"
    ).value;


    /* Link überprüfen */

    if (!videoURL) {

        $("status").textContent =
            "⚠ Bitte füge einen gültigen YouTube-Link ein.";

        return;
    }


    /* Nutzungsrechte überprüfen */

    if (!$("rights").checked) {

        $("status").textContent =
            "⚠ Bitte bestätige deine Nutzungsrechte.";

        return;
    }


    /* Lokale HTML-Vorschau erkennen */

    if (location.protocol === "file:") {

        $("status").textContent =
            "⚠ Starte app.py und öffne http://127.0.0.1:8080.";

        return;
    }


    /* Konvertierung vorbereiten */

    $("go").disabled = true;

    $("logout").disabled = true;

    $("go").textContent =
        "◈ Shiekah-Stein wird aktiviert ...";

    $("download").hidden = true;

    $("wheel").hidden = false;

    $("progress").removeAttribute("value");

    if (blobUrl) {

        URL.revokeObjectURL(blobUrl);

        blobUrl = null;
    }

    try {

        /* Server überprüfen */

        $("status").textContent =
            "Verbindung zum Schrein wird hergestellt ...";

        const serverOnline = await checkServer();

        if (!serverOnline) {

            throw new Error(
                "Python-Server nicht erreichbar. Starte app.py und öffne http://127.0.0.1:8080."
            );
        }


        /* Konvertierung starten */

        $("status").textContent =
            "Die Audiospur wird heruntergeladen und konvertiert ...";

        const response = await fetch("/api/convert", {

            method: "POST",

            headers: {

                "Content-Type": "application/json"
            },

            body: JSON.stringify({

                url: videoURL,

                quality: quality,

                rights: true
            })
        });


        /* Serverfehler auswerten */

        if (!response.ok) {

            const error = await response.json().catch(
                () => ({
                    error: `Serverfehler: HTTP ${response.status}`
                })
            );

            throw new Error(
                error.error || "Konvertierung fehlgeschlagen."
            );
        }


        /* MP3-Datei überprüfen */

        const contentType =
            response.headers.get("Content-Type") || "";

        if (!contentType.includes("audio/mpeg")) {

            throw new Error(
                "Der Server hat keine gültige MP3-Datei zurückgegeben."
            );
        }


        /* Videotitel übernehmen */

        let title = "Hyrule Audio";

        try {

            title = decodeURIComponent(
                response.headers.get("X-Audio-Title")
                || "Hyrule Audio"
            );

        } catch {}


        /* Download vorbereiten */

        const blob = await response.blob();

        if (blob.size === 0) {

            throw new Error(
                "Die MP3-Datei ist leer."
            );
        }

        blobUrl = URL.createObjectURL(blob);

        $("download").href = blobUrl;

        $("download").download =
            title.replace(/[\\/:*?"<>|]/g, "_") + ".mp3";

        $("download").hidden = false;


        /* Krog-Samen hinzufügen */

        const p = current();

        p.seeds++;

        p.journal.unshift({

            title,

            quality,

            date: new Date().toISOString()
        });

        p.journal = p.journal.slice(0, 30);

        persist();

        update();

        $('maronus').classList.add('awake');

        $('download').classList.remove('opened');


        /* Erfolgsmeldung */

        $("status").textContent =
            "✦ Schrein abgeschlossen! Du erhältst einen Krog-Samen.";

        $("progress").max = 100;

        $("progress").value = 100;

    } catch (error) {

        $("status").textContent =
            "⚠ " + error.message;

        $("wheel").hidden = true;

        console.error(
            "Konvertierungsfehler:",
            error
        );

    } finally {

        $("go").disabled = false;

        $("logout").disabled = false;

        $("go").textContent =
            "◈ Konvertierung starten";

        $("wheel").hidden = true;
    }
};


/* ==========================================
   SCHATZTRUHENANIMATION
   ========================================== */

$("download").addEventListener("click", () => {

    $("download").classList.add("opened");
});